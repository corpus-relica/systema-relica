import { draftAt, withoutDrafts } from "../drafts/draft-scope";
import { Injectable, Logger, Inject } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import type {
  DeleteScope,
  FactValidationError,
  PreviewFactCheck,
  RelationTree,
} from "@relica/websocket-contracts";
import type { NamedRef } from "@relica/types";
import {
  CLASSIFICATION,
  SPECIALIZATION,
  Uid,
  compareUids,
  isUid,
  lowestUid,
} from "@relica/types";
import { UnresolvedEntityError } from "../../../orchestration/definition/readers/entity-names";

export const KIND_VALUES_SHOWN = 25;
export const KIND_LIST_SHOWN = 25;

/**
 * Answers why Archivist rejected a batch: one line per rejected fact, or its
 * message when it names none.
 */
export function describeBatchRejection(response: {
  message?: string;
  validationErrors?: FactValidationError[];
}): string {
  const errors = response.validationErrors ?? [];
  if (errors.length === 0) {
    return response.message || "Archivist rejected the batch";
  }
  return [
    response.message || "Batch validation failed",
    ...errors.map((e) => {
      const lh = e.lh_object_name || e.lh_object_uid;
      const rel = e.rel_type_name || e.rel_type_uid;
      const rh = e.rh_object_name || e.rh_object_uid;
      return `fact ${e.index + 1} (${lh} / ${rel} / ${rh}): ${e.message}`;
    }),
  ].join("\n");
}

/**
 * Answers the things on one side of these facts, each once, with the name the
 * fact stores.
 */
export function refsFromFacts(facts: any[], side: "lh" | "rh"): NamedRef[] {
  const named = new Map<Uid, string>();
  for (const fact of facts) {
    const refUid = fact[`${side}_object_uid`];
    if (!isUid(refUid) || named.has(refUid)) continue;
    named.set(refUid, fact[`${side}_object_name`] ?? "");
  }
  return [...named].map(([refUid, name]) => ({ uid: refUid, name }));
}

/** The first `cap`, lowest UID first, and how many there are. */
function firstByUid(
  refs: NamedRef[],
  cap: number,
): { refs: NamedRef[]; total: number } {
  return {
    refs: [...refs].sort((a, b) => compareUids(a.uid, b.uid)).slice(0, cap),
    total: refs.length,
  };
}

const asArray = (response: unknown): any[] =>
  Array.isArray(response) ? response : [];

/** Throws unless this is UID text. */
export function assertUid(uid: unknown, method: string): asserts uid is Uid {
  if (!isUid(uid)) {
    throw new TypeError(
      `${method}: ${JSON.stringify(uid)} isn't a UID (a UID is text: digits, or # and a number)`,
    );
  }
}

/** `lowestUid` of a non-empty list, else null. */
const lowestOf = (uids: Uid[]): Uid | null =>
  uids.length ? lowestUid(uids) ?? null : null;

@Injectable()
export class ArchivistService {
  private readonly logger = new Logger(ArchivistService.name);

  constructor(
    @Inject("ARCHIVIST_CLIENT")
    private readonly archivistClient: ArchivistSocketClient,
  ) {}

  /**
   * Answers whether a thing is a kind, an individual or a qualification.
   * @throws if the UID isn't UID text, or if Archivist answers nothing
   */
  async getEntityType(uid: Uid): Promise<string> {
    assertUid(uid, "getEntityType");
    this.logger.debug(`Getting entity type for UID: ${uid}`);
    const response = await this.archivistClient.getEntityType(uid);
    if (response?.type) return response.type;
    throw new UnresolvedEntityError([uid]);
  }

  /**
   * Answers a thing's category, "anything" when it is in none.
   * @throws if Archivist answers nothing
   */
  async getEntityCategory(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<string> {
    assertUid(uid, "getEntityCategory");
    this.logger.debug(`Getting entity category for UID: ${uid}`);
    const response = await this.archivistClient.getEntityCategory(
      uid,
      visibleCollections,
    );
    if (!response) throw new UnresolvedEntityError([uid]);
    return response;
  }

  /**
   * The facts of one relation type on a kind and its supertypes, in the
   * caller's collections. Archivist errors propagate: an empty list
   * means there is nothing to see.
   */
  async getCoreSample(
    uid: Uid,
    relTypeUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any[]> {
    const response = await this.archivistClient.getCoreSample(
      uid,
      relTypeUid,
      visibleCollections,
    );
    const facts = response?.data;
    return Array.isArray(facts) ? facts : [];
  }

  /**
   * Answers the facts with this thing on the left and this relation or one of
   * its subtypes; empty when the lookup fails.
   */
  async getRelatedFacts(
    uid: Uid,
    relTypeUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any[]> {
    assertUid(uid, "getRelatedFacts");
    assertUid(relTypeUid, "getRelatedFacts");
    this.logger.debug(
      `Getting related facts for UID: ${uid}, relTypeUid: ${relTypeUid}`,
    );

    try {
      const response = await this.archivistClient.getRelatedOnUIDSubtypeCone(
        uid,
        relTypeUid,
        visibleCollections,
      );

      return response || [];
    } catch (error) {
      this.logger.error(
        `Failed to get related facts for UID: ${uid}, relTypeUid: ${relTypeUid}`,
        error,
      );
      return [];
    }
  }

  /**
   * Each entity's nature (kind, individual, qualification) and category, as
   * the caller's collections define it. Errors propagate.
   */
  async getEntitiesMetadata(
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<Map<Uid, { nature: string; category: string }>> {
    const stored = withoutDrafts(uids);
    const result = stored.length
      ? await this.archivistClient.getEntitiesMetadata(
          stored,
          visibleCollections,
        )
      : { entities: [] };
    const metadata = new Map<Uid, { nature: string; category: string }>(
      result.entities.map((e): [Uid, { nature: string; category: string }] => [
        e.uid,
        { nature: e.nature, category: e.category },
      ]),
    );
    for (const uid of uids) {
      const draft = draftAt(uid);
      if (draft) {
        metadata.set(uid, {
          nature: draft.nature ?? "kind",
          category: draft.category,
        });
      }
    }
    return metadata;
  }

  /**
   * A kind's ancestors on the taxonomy spine (the cached lineage), as far as
   * the caller's collections show their specialization facts; the kind itself
   * is left out. Errors propagate.
   */
  async getAncestors(uid: Uid, visibleCollections: Uid[]): Promise<Uid[]> {
    const draft = draftAt(uid);
    if (draft) {
      const above = await Promise.all(
        (draft.supertypes ?? []).map((s) =>
          this.getAncestors(s, visibleCollections),
        ),
      );
      return [...new Set([...(draft.supertypes ?? []), ...above.flat()])];
    }
    const result = await this.archivistClient.getSpecializationHierarchy(
      uid,
      visibleCollections,
    );
    const hierarchy = result?.data ?? result;
    return [
      ...new Set<Uid>(
        (hierarchy?.entities ?? [])
          .map((c: { uid: unknown }) => c.uid)
          .filter(isUid),
      ),
    ].filter((ancestor) => ancestor !== uid);
  }

  /**
   * The names of a kind's values (its 1726 qualifications) in the
   * caller's collections. Errors propagate.
   */
  async getQualificationNames(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<string[]> {
    if (draftAt(uid)) return [];
    const facts = await this.archivistClient.getQualifications(
      uid,
      visibleCollections,
    );
    return (Array.isArray(facts) ? facts : [])
      .filter((fact: any) => fact.rh_object_uid === uid)
      .map((fact: any) => fact.lh_object_name)
      .filter((name: unknown): name is string => typeof name === "string");
  }

  /**
   * The kinds a value qualifies (`uid > 1726 > kind`) in the caller's
   * collections. Errors propagate.
   */
  async getValueKinds(uid: Uid, visibleCollections: Uid[]): Promise<Uid[]> {
    if (draftAt(uid)) return [];
    const facts = await this.archivistClient.getQualifications(
      uid,
      visibleCollections,
    );
    return (Array.isArray(facts) ? facts : [])
      .filter((fact: any) => fact.lh_object_uid === uid)
      .map((fact: any) => fact.rh_object_uid as Uid);
  }

  /**
   * A kind's values (`value > 1726 > uid`), the first `cap` of them, lowest
   * UID first, with how many there are; and the kinds `uid` is itself a
   * value of (`uid > 1726 > kind`). In the caller's collections, for the
   * details panel. Errors propagate.
   */
  async getKindValues(
    uid: Uid,
    visibleCollections: Uid[],
    cap: number,
  ): Promise<{ values: NamedRef[]; total: number; valueOf: NamedRef[] }> {
    if (draftAt(uid)) return { values: [], total: 0, valueOf: [] };
    const facts = await this.archivistClient.getQualifications(
      uid,
      visibleCollections,
    );
    const values = new Map<Uid, string>();
    const valueOf = new Map<Uid, string>();
    for (const fact of Array.isArray(facts) ? facts : []) {
      const lh = fact.lh_object_uid;
      const rh = fact.rh_object_uid;
      if (rh === uid && !values.has(lh)) {
        values.set(lh, fact.lh_object_name ?? "");
      } else if (lh === uid && !valueOf.has(rh)) {
        valueOf.set(rh, fact.rh_object_name ?? "");
      }
    }
    const refs = (named: Map<Uid, string>) =>
      [...named]
        .map(([refUid, name]) => ({ uid: refUid, name }))
        .sort((a, b) => compareUids(a.uid, b.uid));
    return {
      values: refs(values).slice(0, cap),
      total: values.size,
      valueOf: refs(valueOf),
    };
  }

  /**
   * Answers the value of `kind` called exactly `name` in the caller's
   * collections, or null; the lowest UID when the name repeats. Archivist's
   * errors propagate.
   */
  async findValueByName(
    kind: Uid,
    name: string,
    visibleCollections: Uid[],
  ): Promise<Uid | null> {
    if (draftAt(kind)) return null;
    const facts = await this.archivistClient.getQualifications(
      kind,
      visibleCollections,
    );
    const uids = (Array.isArray(facts) ? facts : [])
      .filter(
        (fact: any) =>
          fact.rh_object_uid === kind && fact.lh_object_name === name,
      )
      .map((fact: any) => fact.lh_object_uid as Uid);
    return lowestOf(uids);
  }

  /**
   * Answers the individual classified directly under `kind` and called exactly
   * `name` in the caller's collections, or null; the lowest UID when the name
   * repeats. Archivist's errors propagate.
   */
  async findIndividualByName(
    kind: Uid,
    name: string,
    visibleCollections: Uid[],
  ): Promise<Uid | null> {
    const facts = await this.archivistClient.getClassified(
      kind,
      visibleCollections,
    );
    const uids = (Array.isArray(facts) ? facts : [])
      .filter(
        (fact: any) =>
          fact.rel_type_uid === CLASSIFICATION &&
          fact.rh_object_uid === kind &&
          fact.lh_object_name === name,
      )
      .map((fact: any) => fact.lh_object_uid as Uid);
    return lowestOf(uids);
  }

  /**
   * Answers the direct subtype of `supertype` called exactly `name` in the
   * caller's collections, or null; the lowest UID when the name repeats.
   * Archivist's errors propagate.
   */
  async findSubtypeByName(
    supertype: Uid,
    name: string,
    visibleCollections: Uid[],
  ): Promise<Uid | null> {
    const facts = await this.archivistClient.getSubtypes(
      supertype,
      visibleCollections,
    );
    const uids = (Array.isArray(facts) ? facts : [])
      .filter(
        (fact: any) =>
          fact.rel_type_uid === SPECIALIZATION &&
          fact.rh_object_uid === supertype &&
          fact.lh_object_name === name,
      )
      .map((fact: any) => fact.lh_object_uid as Uid);
    return lowestOf(uids);
  }

  /**
   * Answers the facts with this thing on the left and exactly this relation,
   * in the caller's collections. Archivist's errors propagate.
   */
  async getFactsWithExactRelation(
    uid: Uid,
    relTypeUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any[]> {
    if (draftAt(uid)) return [];
    const response = await this.archivistClient.getRelatedOnUIDSubtypeCone(
      uid,
      relTypeUid,
      visibleCollections,
    );
    return (Array.isArray(response) ? response : []).filter(
      (fact: any) => fact.rel_type_uid === relTypeUid,
    );
  }

  /**
   * Answers the facts with this thing on either side, leaving out its
   * supertypes and subtypes; empty when the lookup fails.
   */
  async getAllRelatedFacts(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any[]> {
    assertUid(uid, "getAllRelatedFacts");
    this.logger.debug(`Getting all related facts for UID: ${uid}`);

    try {
      const response = await this.archivistClient.getAllRelated(
        uid,
        visibleCollections,
      );

      return response || [];
    } catch (error) {
      this.logger.error(
        `Failed to get all related facts for UID: ${uid}`,
        error,
      );
      return [];
    }
  }

  /** Answers a thing's name, or "Entity" and its UID when none is found. */
  async getEntityName(uid: Uid, visibleCollections: Uid[]): Promise<string> {
    assertUid(uid, "getEntityName");
    this.logger.debug(`Getting entity name for UID: ${uid}`);

    try {
      const response = await this.archivistClient.getEntity(
        uid,
        visibleCollections,
      );

      if (response?.length > 0) {
        return response[0].lh_object_name || `Entity ${uid}`;
      }

      return `Entity ${uid}`;
    } catch (error) {
      this.logger.error(`Failed to get entity name for UID: ${uid}`, error);
      return `Entity ${uid}`;
    }
  }

  /**
   * Answers a thing's definitions, the full text where there is one; empty
   * when the lookup fails.
   */
  async getDefinitions(uid: Uid, visibleCollections: Uid[]): Promise<string[]> {
    assertUid(uid, "getDefinitions");
    this.logger.debug(`Getting definitions for UID: ${uid}`);

    try {
      const response = await this.archivistClient.getDefinitiveFacts(
        uid,
        visibleCollections,
      );

      if (!response || response?.length === 0) return [];

      const facts = Array.isArray(response) ? response : [response];
      const ret = facts
        .map((fact) => fact.full_definition || fact.partial_definition)
        .filter((def) => def && def.trim() !== "");

      return ret;
    } catch (error) {
      this.logger.error(`Failed to get definitions for UID: ${uid}`, error);
      return [];
    }
  }

  /** Answers the UIDs of a kind's supertypes; empty when the lookup fails. */
  async getSupertypes(uid: Uid, visibleCollections: Uid[]): Promise<Uid[]> {
    assertUid(uid, "getSupertypes");
    this.logger.debug(`Getting supertypes for UID: ${uid}`);

    try {
      const response = await this.archivistClient.getSupertypes(
        uid,
        visibleCollections,
      );

      if (!response || response?.length === 0) return [];

      const facts = Array.isArray(response) ? response : [response];
      const ret = facts.map((fact) => fact.rh_object_uid).filter((uid) => uid);

      return ret;
    } catch (error) {
      this.logger.error(`Failed to get supertypes for UID: ${uid}`, error);
      return [];
    }
  }

  /**
   * A kind's supertypes (kind > 1146 > supertype) named, in the order of
   * their facts, in the caller's collections.
   */
  async getSupertypeRefs(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<NamedRef[]> {
    assertUid(uid, "getSupertypeRefs");
    try {
      const facts = asArray(
        await this.archivistClient.getSupertypes(uid, visibleCollections),
      )
        .filter((f) => f.lh_object_uid === uid)
        .sort((a, b) => compareUids(a.fact_uid, b.fact_uid));
      return refsFromFacts(facts, "rh");
    } catch (error) {
      this.logger.error(`Failed to get supertypes for UID: ${uid}`, error);
      return [];
    }
  }

  /**
   * An individual's kinds (individual > 1225 > kind) named, in the order of
   * their facts, in the caller's collections.
   */
  async getClassifierRefs(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<NamedRef[]> {
    assertUid(uid, "getClassifierRefs");
    try {
      const facts = asArray(
        await this.archivistClient.getClassificationFact(
          uid,
          visibleCollections,
        ),
      ).sort((a, b) => compareUids(a.fact_uid, b.fact_uid));
      return refsFromFacts(facts, "rh");
    } catch (error) {
      this.logger.error(`Failed to get classifiers for UID: ${uid}`, error);
      return [];
    }
  }

  /**
   * A kind's direct subtypes (* > 1146 > kind; Archivist's subtypes include
   * the 1726 values, which `getKindValues` lists): the first `cap`, lowest
   * UID first, and how many there are.
   */
  async getSubtypeRefs(
    uid: Uid,
    visibleCollections: Uid[],
    cap: number,
  ): Promise<{ refs: NamedRef[]; total: number }> {
    assertUid(uid, "getSubtypeRefs");
    try {
      const facts = asArray(
        await this.archivistClient.getSubtypes(uid, visibleCollections),
      ).filter(
        (f) => f.rel_type_uid === SPECIALIZATION && f.rh_object_uid === uid,
      );
      return firstByUid(refsFromFacts(facts, "lh"), cap);
    } catch (error) {
      this.logger.error(`Failed to get subtypes for UID: ${uid}`, error);
      return { refs: [], total: 0 };
    }
  }

  /**
   * A kind's individuals (* > 1225 > kind, directly): the first `cap`,
   * lowest UID first, and how many there are.
   */
  async getIndividualRefs(
    uid: Uid,
    visibleCollections: Uid[],
    cap: number,
  ): Promise<{ refs: NamedRef[]; total: number }> {
    assertUid(uid, "getIndividualRefs");
    try {
      const facts = asArray(
        await this.archivistClient.getClassified(uid, visibleCollections),
      ).filter(
        (f) => f.rel_type_uid === CLASSIFICATION && f.rh_object_uid === uid,
      );
      return firstByUid(refsFromFacts(facts, "lh"), cap);
    } catch (error) {
      this.logger.error(`Failed to get individuals for UID: ${uid}`, error);
      return { refs: [], total: 0 };
    }
  }

  /**
   * Answers the kinds that can play a role, nearest grant first, from grants
   * in the caller's collections: the player on the left, the granting level on
   * the right. Archivist's errors propagate.
   */
  async getPossibleRolePlayers(
    roleUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any[]> {
    const response = await this.archivistClient.getPossibleRolePlayers(
      roleUid,
      visibleCollections,
    );
    return asArray(response?.data ?? response);
  }

  /**
   * Answers the tree a thing belongs to along one relation, in the caller's
   * collections: members in order, links by role, and ends. Archivist's errors
   * propagate.
   */
  async getRelationTree(
    uid: Uid,
    relationUid: Uid,
    visibleCollections: Uid[],
  ): Promise<RelationTree> {
    const response = await this.archivistClient.getRelationTree(
      uid,
      relationUid,
      visibleCollections,
    );
    return (response?.data ?? response) as RelationTree;
  }

  /**
   * Answers a relation and every relation under it, as far as the caller's
   * collections show; just the relation itself when the lookup fails.
   */
  async getConeUids(uid: Uid, visibleCollections: Uid[]): Promise<Set<Uid>> {
    assertUid(uid, "getConeUids");
    const cone = new Set<Uid>([uid]);
    try {
      for (const fact of asArray(
        await this.archivistClient.getSubtypesCone(uid, visibleCollections),
      )) {
        if (fact.rel_type_uid === SPECIALIZATION) {
          cone.add(fact.lh_object_uid);
        }
      }
    } catch (error) {
      this.logger.error(`Failed to get the cone of UID: ${uid}`, error);
    }
    return cone;
  }

  /** Answers nothing, whatever the thing. */
  async getQualificationFact(uid: Uid): Promise<Uid[]> {
    this.logger.debug(`Getting qualification for UID: ${uid}`);

    return [];
  }

  /** Answers the UIDs of an individual's kinds; empty when the lookup fails. */
  async getClassifiers(uid: Uid, visibleCollections: Uid[]): Promise<Uid[]> {
    assertUid(uid, "getClassifiers");
    this.logger.debug(`Getting classifiers for UID: ${uid}`);

    try {
      const response = await this.archivistClient.getClassificationFact(
        uid,
        visibleCollections,
      );

      if (response.length > 0) {
        return response.map((fact) => fact.rh_object_uid).filter((uid) => uid);
      }

      return [];
    } catch (error) {
      this.logger.error(`Failed to get classifiers for UID: ${uid}`, error);
      return [];
    }
  }

  async getClassificationFacts(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any[]> {
    assertUid(uid, "getClassificationFacts");
    try {
      return await this.archivistClient.getClassificationFact(
        uid,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(
        `Failed to get classification facts for UID: ${uid}`,
        error,
      );
      return [];
    }
  }

  private methodDefKindUid: Uid | null = null;

  async getMethodDefKindUid(): Promise<Uid | null> {
    if (this.methodDefKindUid !== null) return this.methodDefKindUid;

    try {
      const result = await this.archivistClient.getMethodDefKindUid();
      this.methodDefKindUid = result.methodDefKindUid;
      this.logger.log(`Cached method def kind UID: ${this.methodDefKindUid}`);
      return this.methodDefKindUid;
    } catch (error) {
      this.logger.warn(
        "Failed to resolve method def kind UID — methods may not be seeded",
      );
      return null;
    }
  }

  /** Answers the facts that define a thing, in the caller's collections. */
  async getDefinitiveFacts(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any[]> {
    this.logger.debug(`Getting definitive facts for UID: ${uid}`);
    return await this.archivistClient.getDefinitiveFacts(
      uid,
      visibleCollections,
    );
  }

  /**
   * Answers the facts that define each of these things, in the caller's
   * collections.
   */
  async getDefinitiveFactsBatch(
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<any> {
    this.logger.debug(`Getting definitive facts batch for ${uids.length} UIDs`);
    return await this.archivistClient.getDefinitiveFactsBatch(
      uids,
      visibleCollections,
    );
  }

  /**
   * Create a single fact in the knowledge graph
   * @param fact The fact to persist
   * @returns The created fact with its stored fact_uid
   */
  async createFact(fact: {
    lh_object_uid: Uid;
    rel_type_uid: Uid;
    rh_object_uid: Uid;
    partial_definition?: string;
    collection_uid?: Uid;
    collection_name?: string;
    [key: string]: any;
  }): Promise<any> {
    try {
      const response = await this.archivistClient.submitFact(fact);

      if (!response || response.error) {
        throw new Error(
          response?.error?.message || "Failed to create fact in Archivist",
        );
      }

      return response;
    } catch (error) {
      this.logger.error(`Failed to create fact: ${error.message}`, error);
      throw error;
    }
  }

  /**
   * Answers Archivist's verdict on these facts, writing nothing. Never throws:
   * the status is "unavailable" when the check can't run. Given the caller's
   * collections, it reports facts that already exist there.
   */
  async checkFacts(
    facts: any[],
    visibleCollections?: Uid[],
  ): Promise<PreviewFactCheck> {
    try {
      const result = await this.archivistClient.validateFactBatch(
        facts,
        visibleCollections,
      );
      if (typeof result?.valid !== "boolean") {
        throw new Error("Archivist returned no verdict");
      }
      return {
        status: "checked",
        valid: result.valid,
        message: result.message,
        validationErrors: result.validationErrors ?? [],
      };
    } catch (error) {
      this.logger.warn(`Fact check unavailable: ${error.message}`);
      return {
        status: "unavailable",
        message: error.message,
        validationErrors: [],
      };
    }
  }

  /** Answers whether Archivist is connected now. */
  isConnected(): boolean {
    return this.archivistClient.isConnected();
  }

  /**
   * Writes these facts, if the caller may.
   * @throws with one line per rejected fact when Archivist refuses them
   */
  async createFactBatch(
    facts: Array<{
      lh_object_uid: Uid;
      rel_type_uid: Uid;
      rh_object_uid: Uid;
      partial_definition?: string;
      collection_uid?: Uid;
      collection_name?: string;
      [key: string]: any;
    }>,
    callerScope: DeleteScope,
  ): Promise<any> {
    try {
      const response = await this.archivistClient.submitFactBatch({
        facts,
        callerScope,
      });

      if (!response) {
        throw new Error("Failed to create fact batch in Archivist");
      }
      if (response.success === false) {
        throw new Error(describeBatchRejection(response));
      }
      if (response.error) {
        throw new Error(
          typeof response.error === "string"
            ? response.error
            : response.error.message ||
              "Failed to create fact batch in Archivist",
        );
      }

      return response;
    } catch (error) {
      this.logger.error(`Failed to create fact batch: ${error.message}`, error);
      throw error;
    }
  }

  /**
   * Allocate real entity UIDs from Archivist's UID service.
   * @param count Number of UIDs to allocate
   * @returns Array of allocated positive entity UIDs
   */
  async allocateUIDs(count: number): Promise<Uid[]> {
    try {
      return await this.archivistClient.allocateUIDs(count);
    } catch (error) {
      this.logger.error(
        `Failed to allocate ${count} UIDs: ${error.message}`,
        error,
      );
      throw error;
    }
  }

  async getClassifiedRecursive(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any[]> {
    assertUid(uid, "getClassifiedRecursive");
    this.logger.debug(
      `Getting classified instances recursively for UID: ${uid}`,
    );

    try {
      const response = await this.archivistClient.getClassifiedRecursive(
        uid,
        visibleCollections,
      );

      if (Array.isArray(response)) {
        return response;
      }

      this.logger.warn(`No classified instances found for UID: ${uid}`);
      return [];
    } catch (error) {
      this.logger.error(
        `Failed to get classified instances for UID: ${uid}`,
        error,
      );
      return [];
    }
  }

  async executePull(
    rootUid: Uid,
    spec: any,
    visibleCollections: Uid[],
  ): Promise<any> {
    this.logger.debug(`Executing pull for UID: ${rootUid}`);

    try {
      const response = await this.archivistClient.fetchPull(
        rootUid,
        spec,
        visibleCollections,
      );
      return response;
    } catch (error) {
      this.logger.error(`Failed to execute pull for UID: ${rootUid}`, error);
      throw error;
    }
  }

  /**
   * Answers the facts an edited object would mean, writing nothing. Stored
   * facts and names are looked up only in the caller's collections and global
   * facts.
   */
  async scaffoldFacts(
    spec: any,
    payload: any,
    visibleCollections: Uid[],
    options?: any,
  ): Promise<any> {
    this.logger.debug(`Scaffolding facts from domain object`);

    try {
      const response = await this.archivistClient.scaffoldFacts(
        spec,
        payload,
        visibleCollections,
        options,
      );
      return response;
    } catch (error) {
      this.logger.error(`Failed to scaffold facts`, error);
      throw error;
    }
  }

  async persistFacts(drafts: any[], callerScope: DeleteScope): Promise<any> {
    this.logger.debug(`Persisting ${drafts.length} fact drafts`);

    try {
      const response = await this.archivistClient.persistFacts(
        drafts,
        callerScope,
      );
      return response;
    } catch (error) {
      this.logger.error(`Failed to persist facts`, error);
      throw error;
    }
  }

  /**
   * Answers the kinds of role a relation requires of its two sides, its own or
   * inherited, or null. They are read from every collection.
   */
  async getRequiredRoles(
    uid: Uid,
  ): Promise<{ role1: Uid | null; role2: Uid | null }> {
    const { role1, role2 } = await this.getRequiredRoleKinds(uid);
    return { role1: role1?.uid ?? null, role2: role2?.uid ?? null };
  }

  /**
   * Answers the roles a relation requires of its two sides, its own or
   * inherited, each with its name and where it is declared. They are read from
   * every collection.
   */
  async getRequiredRoleKinds(uid: Uid): Promise<{
    role1: { uid: Uid; name: string; definedOn: Uid } | null;
    role2: { uid: Uid; name: string; definedOn: Uid } | null;
  }> {
    assertUid(uid, "getRequiredRoleKinds");
    this.logger.debug(`Getting required roles for relation UID: ${uid}`);

    try {
      const response = await this.archivistClient.getRequiredRoles(uid);
      const data = response?.data ?? response;
      const role = (
        r?: { uid?: unknown; name?: unknown; definedOn?: unknown } | null,
      ) =>
        isUid(r?.uid)
          ? {
              uid: r.uid as Uid,
              name: String(r.name ?? ""),
              definedOn: isUid(r.definedOn) ? (r.definedOn as Uid) : uid,
            }
          : null;
      return { role1: role(data?.role1), role2: role(data?.role2) };
    } catch (error) {
      this.logger.error(`Failed to get required roles for UID: ${uid}`, error);
      return { role1: null, role2: null };
    }
  }
}
