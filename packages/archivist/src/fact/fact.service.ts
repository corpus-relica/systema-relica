import { Injectable, Logger, Optional } from "@nestjs/common";
import { Fact, isTempUid, Uid } from "@relica/types";
import { UIDService } from "../uid/uid.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import type { StoredFactRow } from "../graph/fact-row";
import { QueryService } from "../query/query.service";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import { ThingChangeBus } from "../events/thing-change-bus.service";
import { EntityService } from "../entity/entity.service";

import {
  subtypes,
  supertypes,
  classified,
  classifiedMultiple,
  factsAboutIndividual,
  allRelatedFactsQuery,
  allRelatedFactsQueryb,
  allRelatedFactsQueryc,
  allRelatedFactsQueryd,
  deleteFactQuery,
  getFactsBatch,
  getFactsBatchOnRelationType,
  getFactsCount,
  createFact,
  factsByRelationTypeQuery,
  countFactsByRelationTypeQuery,
} from "../graph/queries.pg";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import {
  CacheService,
  taxonomyChange,
  taxonomyLhUids,
} from "../cache/cache.service";
import {
  DeleteScope,
  FactValidateBatchResult,
} from "@relica/websocket-contracts";
import { classifyDeleteAccess, DeleteDeniedError } from "./delete-access";
import {
  assertValueUnused,
  isQualification,
  valueUsesQuery,
  ValueInUseError,
  ValueUse,
} from "./value-in-use";
import {
  assertCreateAccess,
  CreateDeniedError,
  DEFAULT_LANGUAGE,
} from "./create-access";
import { libraryDenial } from "./library";
import {
  classifyUpdateAccess,
  columnsToWrite,
  UpdateDeniedError,
} from "./update-access";
import { assertNoDuplicates, findDuplicates, Readings } from "./duplicates";
import {
  AddedTriple,
  assertNoneCutOff,
  assertStaysDefined,
  CutOffError,
  definingRelations,
  GraphChange,
  GROUNDING_RELATIONS,
  LastDefinitionError,
  RunQuery,
  StaysDefined,
  staysDefinedQuery,
  TouchedFact,
} from "./grounding";
import { FactNames } from "./fact-names";
import {
  assertPublicationAllowed,
  PublicationFact,
} from "./publication-access";
import { startOfValidity, statedTimestamp } from "./start-of-validity";
import { relationTreeOf } from "./relation-tree";
import { ValidationService } from "../validation/validation.service";
import { byFactUid } from "../graph/uid-order";

export interface ExportFilterCriteria {
  collections?: Uid[];
  dateRange?: {
    start?: string;
    end?: string;
  };
  creators?: string[];
  factTypes?: Uid[];
  maxRecords?: number;
}

export interface FactExportData {
  fact_uid: Uid;
  lh_object_uid: Uid;
  lh_object_name: string;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_uid: Uid;
  rh_object_name: string;
  created_at: string;
  author?: string;
  collection_uid?: Uid;
  collection_name?: string;
}

/** The fact date columns, `timestamptz` since migration 036 (#1453). */
const DATE_COLUMNS = ["effective_from", "latest_update"] as const;

/**
 * FactService - PostgreSQL implementation
 * Handles all fact-related operations using PostgreSQL via TypeORM.
 */
@Injectable()
export class FactService {
  private readonly logger = new Logger(FactService.name);

  // Helper to normalize PostgreSQL results to standard format
  private normalizeFactResult(fact: any): any {
    if (!fact) return fact;

    const normalized = { ...fact };

    // Convert null to undefined for optional fields
    const undefinedFields = [
      "collection_uid",
      "uom_uid",
      "uom_name",
      "validity_context_uid",
      "successor_uid",
      "author",
      "reference",
    ];

    undefinedFields.forEach((field) => {
      if (normalized[field] === null) {
        normalized[field] = undefined;
      }
    });

    // Convert null/undefined to empty string for text fields
    const emptyStringFields = [
      "partial_definition",
      "full_definition",
      "lh_object_name",
      "rh_object_name",
      "rel_type_name",
      "collection_name",
    ];

    emptyStringFields.forEach((field) => {
      if (normalized[field] === null || normalized[field] === undefined) {
        normalized[field] = "";
      }
    });

    // Handle approval_status - normalize null or 'accepted' to undefined
    if (
      normalized.approval_status === null ||
      normalized.approval_status === "accepted"
    ) {
      normalized.approval_status = undefined;
    }

    // Handle language_uid - default to English if null
    if (normalized.language_uid === null) {
      normalized.language_uid = DEFAULT_LANGUAGE.uid;
    }
    if (normalized.language === null) {
      normalized.language = undefined;
    }

    return normalized;
  }

  private normalizeFactResults(facts: any[]): any[] {
    return facts.map((fact) => this.normalizeFactResult(fact));
  }

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly gellishBaseService: GellishBaseService,
    private readonly cacheService: CacheService,
    private readonly entityService: EntityService,
    private readonly uidService: UIDService,
    private readonly validationService: ValidationService,
    private readonly queryService: QueryService,
    // Optional so specs that build the service without them keep working;
    // FactModule's factory always provides both.
    @Optional() private readonly deletionEvents?: DeletionEventBus,
    @Optional() private readonly thingChanges?: ThingChangeBus,
  ) {}

  /** One statement on the pool, or on the open transaction scope (#1046). */
  private readonly run: RunQuery = (sql, params) =>
    this.graphService.execQuery(sql, params);

  /** Fills and normalises every written fact's names (#1109). */
  private factNamesInstance?: FactNames;
  private get factNames(): FactNames {
    this.factNamesInstance ??= new FactNames(
      this.graphService,
      this.gellishBaseService,
      this.cacheService,
    );
    return this.factNamesInstance;
  }

  getSupertypes = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    const result = await this.graphService.execQuery<Fact>(supertypes, [
      uid,
      visibleCollections,
    ]);
    // Process results to standard format
    const facts = result.map((item) => {
      return this.normalizeFactResult(item);
    });
    return facts;
  };

  getSubtypes = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    const result = await this.graphService.execQuery<Fact>(subtypes, [
      uid,
      visibleCollections,
    ]);
    // Transform results to ensure proper format
    const facts = result.map((item) => {
      return this.normalizeFactResult(item);
    });
    return facts;
  };

  getSubtypesCone = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    const subtypes = await this.cacheService.allDescendantsOf(uid);
    const facts = await Promise.all(
      subtypes.map(async (subtype) => {
        const result = await this.graphService.execQuery<Fact>(supertypes, [
          subtype,
          visibleCollections,
        ]);
        // Transform results to ensure proper format
        return result.map((item) => {
          return this.normalizeFactResult(item);
        });
      }),
    );

    const flattenedFacts = facts.flat();
    return flattenedFacts;
  };

  getClassified = async (
    uid: Uid,
    recursive: boolean = false,
    visibleCollections: Uid[],
  ) => {
    if (visibleCollections.length === 0) return [];

    if (!recursive) {
      const result = await this.graphService.execQuery<Fact>(classified, [
        uid,
        visibleCollections,
      ]);
      if (result.length === 0) return [];
      // Use transformResults and normalize
      const transformed = this.graphService.transformResults(result);
      return this.normalizeFactResults(transformed);
    } else {
      // Get all subtypes including the original type
      const subtypes = await this.cacheService.allDescendantsOf(uid);
      const allTypeUids = [uid, ...subtypes]; // Include the original type

      const result = await this.graphService.execQuery<Fact>(
        classifiedMultiple,
        [allTypeUids, visibleCollections],
      );

      if (result.length === 0) return [];

      // Transform and normalize results
      const transformed = this.graphService.transformResults(result);
      return this.normalizeFactResults(transformed);
    }
  };

  getFactsAboutRole = async (uid: Uid, visibleCollections: Uid[]) => {
    const possRolePlayers =
      await this.gellishBaseService.getPossibleRolePlayers(
        uid,
        visibleCollections,
      );
    const requiringRels =
      await this.gellishBaseService.getRequiringRelations(uid);

    return { possRolePlayers, requiringRels };
  };

  getFactsAboutQuality = async (uid) => {
    return {};
  };

  getFactsAboutAspect = async (uid) => {
    return {};
  };

  getFactsAboutOccurrence = async (uid) => {
    const role1 = await this.gellishBaseService.getRequiredRole1(uid);
    const role2 = await this.gellishBaseService.getRequiredRole2(uid);

    return { reqRoles: [role1, role2] };
  };

  getFactsAboutPhysicalObject = async (uid) => {
    return {};
  };

  getFactsAboutRelation = async (uid) => {
    const role1 = await this.gellishBaseService.getRequiredRole1(uid);
    const role2 = await this.gellishBaseService.getRequiredRole2(uid);

    return { reqRoles: [role1, role2] };
  };

  getFactsAboutKind = async (uid: Uid, visibleCollections: Uid[]) => {
    if (uid === "730000") return {};

    const category = await this.gellishBaseService.getCategory(
      uid,
      visibleCollections,
    );
    const specH = await this.gellishBaseService.getSpecializationHierarchy(
      uid,
      visibleCollections,
    );
    const syn = await this.gellishBaseService.getSynonyms(
      uid,
      visibleCollections,
    );
    const inv = await this.gellishBaseService.getInverses(
      uid,
      visibleCollections,
    );
    const partialDefs = await this.gellishBaseService.getPartialDefs(uid);
    const possRoles = await this.gellishBaseService.getPossibleRoles(uid);

    const commonComponents = {
      category,
      specH,
      syn,
      inv,
      partialDefs,
      possRoles,
    };

    switch (category) {
      case "occurrence":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutOccurrence(uid),
        );
      case "physical object":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutPhysicalObject(uid),
        );
      case "role":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutRole(uid, visibleCollections),
        );
      case "aspect":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutAspect(uid),
        );
      case "relation":
        return Object.assign(
          {},
          commonComponents,
          await this.getFactsAboutRelation(uid),
        );
      default:
        return commonComponents;
    }
  };

  getAllRelatedFacts = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    return this.getAllRelatedFactsImpl(uid, visibleCollections);
  };

  /**
   * Shared enumeration behind getAllRelatedFacts. `scope = null` bypasses the
   * collection filter entirely (SQL: `$3::text[] IS NULL`). Global
   * enumeration exists ONLY for validateReclassification's #898 policy —
   * keep this private and never expose an unscoped path on a caller-facing
   * surface (WS/REST); collection scoping elsewhere is intentional (#721).
   */
  private getAllRelatedFactsImpl = async (uid: Uid, scope: Uid[] | null) => {
    const subtypes1146 = await this.cacheService.allDescendantsOf("1146");
    const subtypes2850 = await this.cacheService.allDescendantsOf("2850");

    const rel_type_uids = subtypes2850.filter(
      (item) => !subtypes1146.includes(item) && item !== "1146",
    );

    const results2850 = await this.graphService.execQuery<Fact>(
      allRelatedFactsQueryc,
      [uid, rel_type_uids, scope],
    );
    const results2850b = await this.graphService.execQuery<Fact>(
      allRelatedFactsQueryd,
      [uid, rel_type_uids, scope],
    );

    const combined = results2850.concat(results2850b);
    // Transform results to ensure proper format
    return combined.map((item) => {
      return this.normalizeFactResult(item);
    });
  };

  getAllRelatedFactsRecursive = async (
    uid: Uid,
    depth = 1,
    visibleCollections: Uid[],
  ) => {
    const maxDepth = 3;
    const actualDepth = Math.min(depth, maxDepth);

    const recurse = async (
      currentUid: Uid,
      currDepth: number,
    ): Promise<Fact[]> => {
      if (currDepth < actualDepth) {
        const result = await this.getAllRelatedFacts(
          currentUid,
          visibleCollections,
        );
        const nextUids = result
          .map((item) => item.lh_object_uid)
          .filter((uid, index, self) => self.indexOf(uid) === index);

        const recursiveResults = await Promise.all(
          nextUids.map((nextUid) => recurse(nextUid, currDepth + 1)),
        );
        return [...result, ...recursiveResults.flat()];
      } else {
        return await this.getAllRelatedFacts(currentUid, visibleCollections);
      }
    };

    const prelimResult: Fact[] = await recurse(uid, 0);
    const uniqueResults: Fact[] = prelimResult.filter((item, index) => {
      const indexOfFirstOccurence = prelimResult.findIndex(
        (item2: Fact) => item2.fact_uid === item.fact_uid,
      );
      return indexOfFirstOccurence === index;
    });

    return uniqueResults;
  };

  getFactsAboutIndividual = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return { factsAboutIndividual: [] };
    const result = await this.graphService.execQuery<Fact>(
      factsAboutIndividual,
      [uid, visibleCollections],
    );
    return { factsAboutIndividual: result };
  };

  /**
   * Update an existing fact: the one fact-update path (#1051), behind
   * `fact:update`, `fact:upsert`, `fact:upsertBatch` and `push:persist`.
   * `scope` describes the caller (Portal builds it from the session; `null`
   * for internal callers only) and is checked on the fact's STORED
   * collection, and on the target when `collection_uid` moves it, before
   * anything is written (see update-access.ts). A fact the caller can't see
   * answers like a missing one; one they may not change throws
   * UpdateDeniedError. Only real columns are written; a change that writes
   * nothing returns the stored row.
   * @throws {Error} If the fact doesn't exist, or no field is given
   */
  async upsertFact(
    factUid: Uid,
    updates: Partial<Fact> | Record<string, unknown>,
    scope: DeleteScope | null,
    batch?: GraphChange,
  ): Promise<Fact> {
    const { fact_uid, ...changes } = updates as Record<string, unknown>;
    if (Object.keys(changes).length === 0) {
      throw new Error("No fields to update");
    }

    // The row before the update: the access check reads its collection,
    // and a changed triple can change the taxonomy.
    const before = await this.gellishBaseService._getFactInternal(factUid);
    const access = before
      ? classifyUpdateAccess(before, changes, scope)
      : "unseen";
    if (access === "unseen") {
      throw new Error(`Fact ${factUid} not found`);
    }
    if (access === "forbidden") {
      this.logger.warn(`Update of fact ${factUid} denied by caller scope`);
      throw (
        libraryDenial(before, scope, `Fact ${factUid}`) ??
        libraryDenial(
          { collection_uid: changes.collection_uid as Uid | null },
          scope,
          `Moving fact ${factUid}: its target`,
        ) ??
        new UpdateDeniedError()
      );
    }

    const set = columnsToWrite(before, changes);
    // The two date columns are timestamptz (#1453): null or '' clears one, a
    // date is written as ISO text, and text that isn't a date isn't written.
    for (const column of DATE_COLUMNS) {
      if (!(column in set)) continue;
      const value = set[column];
      if (value === null || value === "") {
        set[column] = null;
      } else {
        const stated = statedTimestamp(value);
        if (stated) set[column] = stated;
        else delete set[column];
      }
    }
    if ("collection_uid" in set) {
      set.collection_name = await this.collectionNameOf(
        set.collection_uid as Uid | null,
      );
    }
    await assertPublicationAllowed(
      this.run,
      [{ ...before, ...set }],
      scope,
      () => new UpdateDeniedError(),
    );
    const columns = Object.keys(set);
    if (columns.length === 0) {
      return this.normalizeFactResult(before);
    }

    // A changed triple may not cut anything off from the root (#1073);
    // `batch` is the change of the whole batch this update is part of.
    const moved = movedTriple(before, set);
    if (moved) {
      await assertNoneCutOff(
        this.run,
        [before],
        batch ?? { removing: [factUid], adding: [moved] },
        scope,
        () => new UpdateDeniedError(),
      );
    }

    const setClause = columns
      .map((column, index) => `${column} = $${index + 2}`)
      .join(", ");
    const query = `
      UPDATE facts
      SET ${setClause}, updated_at = NOW()
      WHERE fact_uid = $1
      RETURNING *
    `;
    const result = await this.graphService.execQuery<StoredFactRow>(query, [
      factUid,
      ...columns.map((column) => set[column]),
    ]);

    if (result.length === 0) {
      throw new Error(`Fact ${factUid} not found`);
    }

    await this.cacheService.reconcile(taxonomyChange(before, result[0]));
    this.thingChanges?.factChanged(before, result[0]);
    return this.normalizeFactResult(result[0]);
  }

  /**
   * Throws UpdateDeniedError if the caller may not make one of these
   * updates (#1051): every update is checked before any is written, so a
   * denial never sits next to partial writes. A fact the caller can't see is
   * left to the write, which answers it as not found.
   */
  async assertUpdatesAllowed(
    updates: Array<{ fact_uid: Uid } & Record<string, unknown>>,
    scope: DeleteScope | null,
  ): Promise<void> {
    if (scope === null) return;
    for (const { fact_uid, ...changes } of updates) {
      const before = await this.gellishBaseService._getFactInternal(fact_uid);
      if (!before) continue;
      const access = classifyUpdateAccess(before, changes, scope);
      if (access === "forbidden") {
        throw (
          libraryDenial(before, scope, `Fact ${fact_uid}`) ??
          new UpdateDeniedError()
        );
      }
      if (access !== "allowed") continue;
      await assertPublicationAllowed(
        this.run,
        [{ ...before, ...columnsToWrite(before, changes) }],
        scope,
        () => new UpdateDeniedError(),
      );
    }
  }

  /**
   * Throws CutOffError (or, for a thing the caller can't see, UpdateDeniedError)
   * if these updates, with the facts `creating` adds beside them, would cut
   * anything off from the root (#1073), before anything is written. Answers
   * the batch's change, which each `upsertFact` of the batch is then judged
   * by, so the batch is judged as a whole rather than in its order.
   */
  async assertUpdatesKeepGrounded(
    updates: Array<{ fact_uid: Uid } & Record<string, unknown>>,
    scope: DeleteScope | null,
    creating: AddedTriple[] = [],
  ): Promise<GraphChange> {
    const touched: TouchedFact[] = [];
    const change: GraphChange = { removing: [], adding: [...creating] };
    for (const { fact_uid, ...changes } of updates) {
      const before = await this.gellishBaseService._getFactInternal(fact_uid);
      const moved =
        before && movedTriple(before, columnsToWrite(before, changes));
      if (!moved) continue;
      touched.push(before);
      change.removing.push(fact_uid);
      change.adding.push(moved);
    }
    if (touched.length) {
      await assertNoneCutOff(
        this.run,
        touched,
        change,
        scope,
        () => new UpdateDeniedError(),
      );
    }
    return change;
  }

  /**
   * Batch update facts with partial fields, all decided by one caller
   * description (#1051): a denial refuses the whole batch before anything
   * is written; a missing or unseen fact lands in `failed`.
   * @returns Object with successful updates and failures
   */
  async upsertFactsBatch(
    updates: Array<{ fact_uid: Uid } & Partial<Fact>>,
    scope: DeleteScope | null,
  ): Promise<{
    successful: Fact[];
    failed: Array<{ fact_uid: Uid; error: string }>;
  }> {
    await this.assertUpdatesAllowed(updates, scope);
    const change = await this.assertUpdatesKeepGrounded(updates, scope);

    const successful: Fact[] = [];
    const failed: Array<{ fact_uid: Uid; error: string }> = [];

    // Process each update sequentially to maintain transaction integrity
    for (const update of updates) {
      try {
        const { fact_uid, ...fields } = update;
        const updatedFact = await this.upsertFact(
          fact_uid,
          fields,
          scope,
          change,
        );
        successful.push(updatedFact);
      } catch (error) {
        failed.push({
          fact_uid: update.fact_uid,
          error: error.message || "Update failed",
        });
      }
    }

    return { successful, failed };
  }

  getRelatedOnUIDSubtypeCone = async (
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    visibleCollections: Uid[],
  ) => {
    if (visibleCollections.length === 0) return [];

    const subtypesOfRelType = (
      await this.cacheService.allDescendantsOf(rel_type_uid)
    ).concat([rel_type_uid]);

    this.logger.debug(
      `getRelatedOnUIDSubtypeCone: lh_uid=${lh_object_uid}, rel_type=${rel_type_uid}, subtypes=${JSON.stringify(subtypesOfRelType)}`,
    );

    const results = await this.graphService.execQuery<Fact>(
      allRelatedFactsQueryc,
      [lh_object_uid, subtypesOfRelType, visibleCollections],
    );

    this.logger.debug(
      `getRelatedOnUIDSubtypeCone: query returned ${results.length} results`,
    );
    if (results.length > 0) {
      this.logger.debug(`First result: ${JSON.stringify(results[0])}`);
    }

    // Remove duplicates based on fact_uid
    const uniqueResults = results.filter((item: Fact, index: number) => {
      const indexOfFirstOccurence = results.findIndex(
        (item2: Fact) => item2.fact_uid === item.fact_uid,
      );
      return indexOfFirstOccurence === index;
    });

    // If we get an empty result, ensure we return empty array not [{}]
    if (uniqueResults.length === 1 && !uniqueResults[0].fact_uid) {
      this.logger.warn(
        "getRelatedOnUIDSubtypeCone: Returning empty array due to invalid result",
      );
      return [];
    }

    return uniqueResults;
  };

  /**
   * Fact instances of a relation kind — rows where rel_type_uid matches the
   * given kind (or its subtype cone), collection-scoped and paginated.
   */
  getFactInstancesOfRelation = async (
    relTypeUid: Uid,
    visibleCollections: Uid[],
    options: { includeCone?: boolean; page?: number; pageSize?: number } = {},
  ): Promise<{ facts: Fact[]; totalCount: number }> => {
    if (visibleCollections.length === 0) return { facts: [], totalCount: 0 };

    const { includeCone = true, page = 1, pageSize = 25 } = options;

    const relTypeUids = includeCone
      ? (await this.cacheService.allDescendantsOf(relTypeUid)).concat([
          relTypeUid,
        ])
      : [relTypeUid];

    const skip = (Math.max(1, page) - 1) * pageSize;

    const facts = await this.graphService.execQuery<Fact>(
      factsByRelationTypeQuery,
      [relTypeUids, visibleCollections, skip, pageSize],
    );

    const countResult = await this.graphService.execQuery<{ total: number }>(
      countFactsByRelationTypeQuery,
      [relTypeUids, visibleCollections],
    );
    const totalCount = Number(countResult[0]?.total ?? 0);

    return { facts: this.normalizeFactResults(facts), totalCount };
  };

  getFactsRelatingEntities = async (
    uid1: Uid,
    uid2: Uid,
    visibleCollections: Uid[],
  ) => {
    if (visibleCollections.length === 0) return [];

    const results = await this.graphService.execQuery<Fact>(
      allRelatedFactsQuery,
      [uid1, uid2, visibleCollections],
    );

    const resultsb = await this.graphService.execQuery<Fact>(
      allRelatedFactsQueryb,
      [uid1, uid2, visibleCollections],
    );

    const possiblyReduntResults = results.concat(resultsb);
    const uniqueResults = possiblyReduntResults.filter((item, index) => {
      const indexOfFirstOccurence = possiblyReduntResults.findIndex(
        (item2) => item2.fact_uid === item.fact_uid,
      );
      return indexOfFirstOccurence === index;
    });

    return uniqueResults;
  };

  confirmFact = async (fact: Fact): Promise<Fact | null> => {
    try {
      const query = `
        SELECT *
        FROM facts
        WHERE lh_object_uid = $1
          AND rh_object_uid = $2
          AND rel_type_uid = $3
        LIMIT 1
      `;
      const result = await this.graphService.execQuery<Fact>(query, [
        fact.lh_object_uid,
        fact.rh_object_uid,
        fact.rel_type_uid,
      ]);
      if (result.length === 0) {
        return null;
      }
      return result[0];
    } catch (error) {
      this.logger.error("Error while finding fact:", error);
    }
    return null;
  };

  async confirmFactInRelationCone(
    lh_object_uids: Uid[] | null,
    rel_type_uids: Uid[] | null,
    rh_object_uids: Uid[] | null,
  ): Promise<Fact[] | null> {
    if (
      lh_object_uids === null &&
      rel_type_uids === null &&
      rh_object_uids === null
    ) {
      throw new Error(
        "At least one of lh_object_uid, rel_type_uid, or rh_object_uid must be non-null",
      );
    }

    const conditions: string[] = [];
    const params: any[] = [];
    let paramIndex = 1;

    if (lh_object_uids !== null) {
      conditions.push(`lh_object_uid = ANY($${paramIndex}::text[])`);
      params.push(lh_object_uids);
      paramIndex++;
    }

    if (rh_object_uids !== null) {
      conditions.push(`rh_object_uid = ANY($${paramIndex}::text[])`);
      params.push(rh_object_uids);
      paramIndex++;
    }

    if (rel_type_uids !== null) {
      const relSubtypes = [];
      for (let i = 0; i < rel_type_uids.length; i++) {
        const tempSubtypes = await this.cacheService.allDescendantsOf(
          rel_type_uids[i],
        );
        relSubtypes.push(rel_type_uids[i]);
        relSubtypes.push(...tempSubtypes);
      }
      conditions.push(`rel_type_uid = ANY($${paramIndex}::text[])`);
      params.push(relSubtypes);
    }

    const query = `
      SELECT *
      FROM facts
      WHERE ${conditions.join(" AND ")}
    `;

    try {
      const results = await this.graphService.execQuery<Fact>(query, params);

      if (results.length === 0) {
        return [];
      }

      return results;
    } catch (error) {
      this.logger.error("Error while finding facts:", error);
      return null;
    }
  }

  /**
   * Delete one fact. `scope` is the caller's delete authority (#1045); `null`
   * only for internal callers not acting for a user. A fact in a collection
   * the caller can't see answers exactly like a missing fact (`false`); a
   * visible but unwritable one throws DeleteDeniedError. A value's link to
   * its kind (1726) is refused while another fact mentions the value
   * (ValueInUseError, #1122), and a thing's last defining fact while other
   * facts still mention the thing (LastDefinitionError, #810), and a 1146,
   * 1726 or 1225 whose loss would cut a thing off from the root (CutOffError,
   * #1073); `alsoDeleting` names the facts of the same batch, which don't
   * count.
   */
  deleteFact = async (
    uid: Uid,
    scope: DeleteScope | null,
    alsoDeleting: Uid[] = [],
  ) => {
    const client = await this.graphService.getClient();
    let fact;

    try {
      await client.query("BEGIN");

      // Get fact details (write-path: use _internal to bypass collection scoping)
      fact = await this.gellishBaseService._getFactInternal(uid);

      // Handle case where fact doesn't exist
      if (!fact) {
        await client.query("ROLLBACK");
        this.logger.warn(`Fact ${uid} not found for deletion`);
        return false;
      }

      const access = classifyDeleteAccess(fact.collection_uid, scope);
      if (access === "unseen") {
        await client.query("ROLLBACK");
        this.logger.warn(`Fact ${uid} not found for deletion`);
        return false;
      }
      if (access === "forbidden") {
        // catch below rolls back
        throw (
          libraryDenial(fact, scope, `Fact ${uid}`) ?? new DeleteDeniedError()
        );
      }
      if (isQualification(fact)) {
        const { rows: uses } = await client.query(valueUsesQuery, [
          fact.lh_object_uid,
          [fact.fact_uid, ...alsoDeleting],
        ]);
        assertValueUnused(fact.lh_object_name, uses, scope);
      }
      const defining = await definingRelations(this.cacheService);
      if (defining.includes(fact.rel_type_uid)) {
        const { rows } = await client.query(staysDefinedQuery, [
          fact.lh_object_uid,
          defining,
          [fact.fact_uid, ...alsoDeleting],
        ]);
        assertStaysDefined(fact.lh_object_name, rows[0]);
      }
      if (GROUNDING_RELATIONS.includes(fact.rel_type_uid)) {
        await assertNoneCutOff(
          async (sql, params) => (await client.query(sql, params)).rows,
          [fact],
          { removing: [fact.fact_uid, ...alsoDeleting], adding: [] },
          scope,
          () => new DeleteDeniedError(),
        );
      }

      await client.query(deleteFactQuery, [fact.fact_uid]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      if (error instanceof DeleteDeniedError) {
        this.logger.warn(`Delete of fact ${uid} denied by caller scope`);
      } else if (
        error instanceof ValueInUseError ||
        error instanceof LastDefinitionError ||
        error instanceof CutOffError
      ) {
        this.logger.warn(`Delete of fact ${uid} refused: ${error.message}`);
      } else {
        this.logger.error(`Error deleting fact ${uid}:`, error);
      }
      throw error;
    } finally {
      client.release();
    }

    // After COMMIT and outside the try: the delete has happened (#1044).
    await this.cacheService.reconcile(taxonomyLhUids([fact]));
    this.deletionEvents?.factsDeleted([fact]);
    return { result: "success", uid: uid, deletedFact: fact };
  };

  /**
   * Delete several facts. Every fact is checked before any is deleted: with
   * a scope, one visible-but-unwritable fact denies the whole batch, while an
   * unseen one is skipped exactly like a missing one (`false`); a value's
   * link (1726) still used by a fact outside the batch refuses it (#1122),
   * as does leaving a thing undefined (#810) or cut off from the root (#1073).
   */
  deleteFacts = async (uids: Uid[], scope: DeleteScope | null) => {
    const facts = await Promise.all(
      uids.map((uid) => this.gellishBaseService._getFactInternal(uid)),
    );
    if (scope !== null) {
      const denied = facts.find(
        (fact) =>
          fact &&
          classifyDeleteAccess(fact.collection_uid, scope) === "forbidden",
      );
      if (denied) {
        throw (
          libraryDenial(denied, scope, `Fact ${denied.fact_uid}`) ??
          new DeleteDeniedError()
        );
      }
    }
    const batch: Uid[] = [...uids];
    for (const fact of facts) {
      if (!fact || !isQualification(fact)) continue;
      if (classifyDeleteAccess(fact.collection_uid, scope) === "unseen") {
        continue;
      }
      const uses = await this.graphService.execQuery<ValueUse>(valueUsesQuery, [
        fact.lh_object_uid,
        batch,
      ]);
      assertValueUnused(fact.lh_object_name, uses, scope);
    }
    // A thing left undefined by the batch but still mentioned outside it
    // refuses the whole batch (#810).
    const defining = await definingRelations(this.cacheService);
    for (const fact of facts) {
      if (!fact || !defining.includes(fact.rel_type_uid)) continue;
      if (classifyDeleteAccess(fact.collection_uid, scope) === "unseen") {
        continue;
      }
      const [state] = await this.graphService.execQuery<StaysDefined>(
        staysDefinedQuery,
        [fact.lh_object_uid, defining, batch],
      );
      assertStaysDefined(fact.lh_object_name, state);
    }
    // ...and so does a thing the batch would cut off from the root (#1073).
    await assertNoneCutOff(
      this.run,
      facts.filter(
        (fact) =>
          fact && classifyDeleteAccess(fact.collection_uid, scope) !== "unseen",
      ),
      { removing: batch, adding: [] },
      scope,
      () => new DeleteDeniedError(),
    );

    const results = await Promise.all(
      uids.map(async (uid) => {
        try {
          return await this.deleteFact(uid, scope, batch);
        } catch (error) {
          this.logger.error(`Error deleting fact ${uid}:`, error.message);
          return false;
        }
      }),
    );

    return results;
  };

  async assertCreatesAllowed(
    facts: Array<PublicationFact & { collection_uid?: Uid | null }>,
    scope: DeleteScope | null,
  ): Promise<void> {
    assertCreateAccess(facts, scope);
    await assertPublicationAllowed(
      this.run,
      facts,
      scope,
      () => new CreateDeniedError(),
    );
  }

  /**
   * `scope` describes the caller (#1102): Portal builds it from the session,
   * and `null` is for internal callers only. Checked before anything is
   * reserved or written.
   */
  submitBinaryFact = async (fact, scope: DeleteScope | null) => {
    await this.assertCreatesAllowed([fact], scope);

    const [lh_object_uid, rh_object_uid] =
      await this.uidService.reserveEntityUID(2);
    const [fact_uid] = await this.uidService.reserveFactUID(1);

    let finalFact = Object.assign({}, fact, { fact_uid });
    finalFact.collection_name = await this.collectionNameOf(
      finalFact.collection_uid,
    );
    Object.assign(finalFact, this.languageOf(finalFact));

    // A temporary UID (1–99, #1263) on either side is a new thing
    if (isTempUid(fact.lh_object_uid)) {
      finalFact = Object.assign({}, finalFact, {
        lh_object_uid,
      });
    }

    // A date's UID is the date itself (`isDateUid`, #1125): never a
    // temporary UID, so it is written as given.

    if (isTempUid(fact.rh_object_uid)) {
      finalFact = Object.assign({}, finalFact, {
        rh_object_uid,
      });
    }

    await this.factNames.complete(
      [finalFact],
      scope?.visibleCollections ?? null,
    );
    await this.refuseDuplicates([finalFact], scope?.visibleCollections ?? null);

    // Create the fact with PostgreSQL
    const params = [
      finalFact.fact_uid,
      finalFact.lh_object_uid,
      finalFact.rh_object_uid,
      finalFact.rel_type_uid,
      finalFact.lh_object_name || "",
      finalFact.rh_object_name || "",
      finalFact.rel_type_name || "",
      finalFact.partial_definition || "",
      finalFact.full_definition || "",
      finalFact.collection_uid || null,
      finalFact.collection_name || "",
      finalFact.language_uid || null,
      finalFact.language || "",
      finalFact.approval_status || "accepted",
      finalFact.author || null,
      finalFact.reference || null,
      finalFact.sequence || null,
      finalFact.lh_context_uid || null,
      finalFact.lh_context_name || "",
      finalFact.lh_role_uid || null,
      finalFact.lh_role_name || "",
      finalFact.lh_cardinalities || "",
      finalFact.rh_role_uid || null,
      finalFact.rh_role_name || "",
      finalFact.rh_cardinalities || "",
      finalFact.uom_uid || null,
      finalFact.uom_name || "",
      finalFact.remarks || "",
      finalFact.successor_uid || null,
      // A start only when stated, or now for a new 1146/1726 (#1451).
      startOfValidity(finalFact, new Date().toISOString()),
      statedTimestamp(finalFact.latest_update) ?? new Date().toISOString(),
      finalFact.validity_context_uid || null,
      finalFact.validity_context_name || "",
      finalFact.intention || "",
      // Gellish columns 13 and 6 (#1453): only when stated
      finalFact.creator_uid ?? null,
      finalFact.author_uid ?? null,
      // Note: created_at and updated_at are handled by CURRENT_TIMESTAMP in the query
    ];

    const result = await this.graphService.execWriteQuery<StoredFactRow>(
      createFact,
      params,
    );

    if (!result || result.length == 0) {
      throw new Error("Execution of createFact failed");
    }

    const returnFact = result[0];
    await this.cacheService.reconcile(taxonomyLhUids([returnFact]));
    this.thingChanges?.factsCreated([returnFact]);

    return returnFact;
  };

  /** See submitBinaryFact for `scope`; the whole batch is checked first. */
  submitBinaryFacts = async (facts, scope: DeleteScope | null) => {
    await this.assertCreatesAllowed(facts, scope);

    this.logger.log(`/////  submitBinaryFacts  /////`);
    this.logger.log(facts);

    const tempUIDs = Array.from(
      facts
        .reduce((acc, fact) => {
          if (isTempUid(fact.lh_object_uid)) acc.add(fact.lh_object_uid);
          if (isTempUid(fact.rh_object_uid)) acc.add(fact.rh_object_uid);
          if (isTempUid(fact.rel_type_uid)) acc.add(fact.rel_type_uid);
          return acc;
        }, new Set<Uid>())
        .values(),
    );

    // Allocate entity UIDs for temp UIDs (one batch round trip)
    const newUIDMap = new Map<Uid, Uid>();
    if (tempUIDs.length > 0) {
      const entityUids = await this.uidService.reserveEntityUID(
        tempUIDs.length,
      );
      (tempUIDs as Uid[]).forEach((tempUID, i) => {
        newUIDMap.set(tempUID, entityUids[i]);
      });
    }

    // Allocate fact UIDs (one batch round trip) and resolve temp UIDs
    const factUids =
      facts.length > 0
        ? await this.uidService.reserveFactUID(facts.length)
        : [];
    const resolvedFacts = [];
    for (const [i, fact] of facts.entries()) {
      const { lh_object_uid, rel_type_uid, rh_object_uid } = fact;
      const fact_uid = factUids[i];

      // if the uid is a temp uid, replace it with the new uid
      resolvedFacts.push(
        Object.assign({}, fact, {
          fact_uid,
          lh_object_uid: isTempUid(lh_object_uid)
            ? newUIDMap.get(lh_object_uid)
            : lh_object_uid,
          rh_object_uid: isTempUid(rh_object_uid)
            ? newUIDMap.get(rh_object_uid)
            : rh_object_uid,
          rel_type_uid: isTempUid(rel_type_uid)
            ? newUIDMap.get(rel_type_uid)
            : rel_type_uid,
        }),
      );
    }

    await this.factNames.complete(
      resolvedFacts,
      scope?.visibleCollections ?? null,
    );
    await this.refuseDuplicates(
      resolvedFacts,
      scope?.visibleCollections ?? null,
    );

    console.log("$$$$$$$$$$$$$$$$$ -- Updating cache with new facts...");
    console.log(resolvedFacts);

    // Keyed by collection UID (text); null is a global fact, with no name.
    const collectionNames = new Map<Uid | null, string>();
    for (const uid of new Set<Uid | null>(
      resolvedFacts.map((fact) => fact.collection_uid || null),
    )) {
      collectionNames.set(uid, await this.collectionNameOf(uid));
    }
    const factsWithCollectionNames = resolvedFacts.map((fact) =>
      Object.assign({}, fact, this.languageOf(fact), {
        collection_name: collectionNames.get(fact.collection_uid || null),
      }),
    );

    const client = await this.graphService.getClient();

    try {
      await client.query("BEGIN");

      // Batch insert facts using VALUES with multiple rows
      // Matches full column set from createFact query (queries.pg.ts)
      const COLS_PER_FACT = 36;
      const insertQuery = `
        INSERT INTO facts (
          fact_uid, lh_object_uid, rh_object_uid, rel_type_uid,
          lh_object_name, rh_object_name, rel_type_name,
          partial_definition, full_definition,
          collection_uid, collection_name,
          language_uid, language,
          approval_status, author, reference,
          sequence,
          lh_context_uid, lh_context_name, lh_role_uid, lh_role_name, lh_cardinalities,
          rh_role_uid, rh_role_name, rh_cardinalities,
          uom_uid, uom_name,
          remarks, successor_uid,
          effective_from, latest_update,
          validity_context_uid, validity_context_name,
          intention,
          creator_uid, author_uid,
          created_at, updated_at
        ) VALUES ${factsWithCollectionNames
          .map((_, index) => {
            const base = index * COLS_PER_FACT;
            const placeholders = Array.from(
              { length: COLS_PER_FACT },
              (__, i) => `$${base + i + 1}`,
            ).join(", ");
            return `(${placeholders}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`;
          })
          .join(", ")}
        RETURNING *
      `;

      // Flatten all parameters into a single array
      const now = new Date().toISOString();
      const params = factsWithCollectionNames.flatMap((fact) => [
        fact.fact_uid,
        fact.lh_object_uid,
        fact.rh_object_uid,
        fact.rel_type_uid,
        fact.lh_object_name || "",
        fact.rh_object_name || "",
        fact.rel_type_name || "",
        fact.partial_definition || "",
        fact.full_definition || "",
        fact.collection_uid || null,
        fact.collection_name || "",
        fact.language_uid || null,
        fact.language || "",
        fact.approval_status || "accepted",
        fact.author || null,
        fact.reference || null,
        fact.sequence || null,
        fact.lh_context_uid || null,
        fact.lh_context_name || "",
        fact.lh_role_uid || null,
        fact.lh_role_name || "",
        fact.lh_cardinalities || "",
        fact.rh_role_uid || null,
        fact.rh_role_name || "",
        fact.rh_cardinalities || "",
        fact.uom_uid || null,
        fact.uom_name || "",
        fact.remarks || "",
        fact.successor_uid || null,
        startOfValidity(fact, now),
        statedTimestamp(fact.latest_update) ?? now,
        fact.validity_context_uid || null,
        fact.validity_context_name || "",
        fact.intention || "",
        // Gellish columns 13 and 6 (#1453): only when stated
        fact.creator_uid ?? null,
        fact.author_uid ?? null,
      ]);

      const result = await client.query(insertQuery, params);

      await client.query("COMMIT");

      const returnFacts = result.rows;

      await this.cacheService.reconcile(taxonomyLhUids(returnFacts));
      this.thingChanges?.factsCreated(returnFacts);

      // Return the facts in the expected format
      return { facts: returnFacts };
    } catch (error) {
      await client.query("ROLLBACK");
      this.logger.error(
        `Error in submitBinaryFacts: ${error.message}`,
        error.stack,
      );
      throw error;
    } finally {
      client.release();
    }
  };

  /**
   * A new fact's collection name always comes from its uid; a name the
   * caller sent is ignored (#1102).
   */
  private async collectionNameOf(
    collectionUid: Uid | null | undefined,
  ): Promise<string> {
    const uid = collectionUid;
    if (!uid) return "";
    try {
      const names = await this.gellishBaseService.getNames(uid);
      return names?.[0] ?? "";
    } catch (error) {
      this.logger.warn(
        `Failed to resolve collection_name for collection_uid ${uid}: ${error.message}`,
      );
      return "";
    }
  }

  /** A fact written without a language is English (#1102). */
  private languageOf(fact: any): { language_uid: Uid; language: string } {
    return fact.language_uid
      ? { language_uid: fact.language_uid, language: fact.language || "" }
      : { language_uid: DEFAULT_LANGUAGE.uid, language: DEFAULT_LANGUAGE.name };
  }

  // Validation methods using existing ValidationService
  validateFact = async (
    fact: any,
  ): Promise<{ valid: boolean; message?: string }> => {
    try {
      const result =
        await this.validationService.simpleValidateBinaryFact(fact);
      return { valid: result.isValid, message: result.message };
    } catch (error) {
      this.logger.error(`Fact validation failed: ${error.message}`);
      return { valid: false, message: `Validation error: ${error.message}` };
    }
  };

  validateFacts = async (
    facts: any[],
  ): Promise<{
    valid: boolean;
    message?: string;
    errors?: Array<{
      index: number;
      lh_object_uid?: Uid;
      lh_object_name?: string;
      rel_type_uid?: Uid;
      rel_type_name?: string;
      rh_object_uid?: Uid;
      rh_object_name?: string;
      field?: string;
      expected?: string;
      actual?: string;
      message: string;
    }>;
  }> => {
    try {
      // One fact that makes the validator throw (e.g. a relation with no
      // required role) is that fact's error, not the whole batch's (#1265).
      const validationResults = await Promise.all(
        facts.map(async (fact, index) => {
          try {
            const result =
              await this.validationService.simpleValidateBinaryFact(fact);
            return { fact, index, ...result };
          } catch (error) {
            return {
              fact,
              index,
              isValid: false,
              field: "general",
              expected: undefined,
              actual: undefined,
              message: `Validation error: ${error.message}`,
            };
          }
        }),
      );

      const invalidFacts = validationResults.filter((r) => !r.isValid);
      if (invalidFacts.length > 0) {
        const errors = invalidFacts.map((r) => ({
          index: r.index,
          lh_object_uid: r.fact.lh_object_uid,
          lh_object_name: r.fact.lh_object_name,
          rel_type_uid: r.fact.rel_type_uid,
          rel_type_name: r.fact.rel_type_name,
          rh_object_uid: r.fact.rh_object_uid,
          rh_object_name: r.fact.rh_object_name,
          field: r.field,
          expected: r.expected,
          actual: r.actual,
          message: r.message,
        }));
        return {
          valid: false,
          message: `${invalidFacts.length} of ${facts.length} facts failed validation`,
          errors,
        };
      }

      return { valid: true };
    } catch (error) {
      this.logger.error(`Facts validation failed: ${error.message}`);
      return { valid: false, message: `Validation error: ${error.message}` };
    }
  };

  /**
   * The check fact:submitBatch runs before writing, shared with the
   * fact:validateBatch dry run (#1105) and the method dry runs' verdict
   * (#1265), so all three always agree: complete the names the write would
   * store (in place, on the facts given; pass copies to keep the originals;
   * `visible` as for FactNames.complete), then validate every fact. Errors
   * index into `facts`.
   */
  checkBatch = async (
    facts: any[],
    visible: Uid[] | null = null,
    duplicatesIn?: Uid[],
  ): Promise<FactValidateBatchResult> => {
    await this.factNames.complete(facts, visible);
    const validation = await this.validateFacts(facts);
    // A fact that already exists in `duplicatesIn` (the caller's visible
    // collections), or is given twice, is refused at write (#810); without a
    // caller there is no telling what they can see, so it isn't looked for.
    const duplicates = duplicatesIn
      ? await this.duplicatesOf(facts, duplicatesIn)
      : [];
    if (validation.valid && !duplicates.length) {
      return { valid: true, validationErrors: [] };
    }
    const errors = [
      ...((validation.errors ??
        []) as FactValidateBatchResult["validationErrors"]),
      ...duplicates.map(({ index, message }) => {
        const fact = facts[index];
        return {
          index,
          lh_object_uid: fact.lh_object_uid,
          lh_object_name: fact.lh_object_name,
          rel_type_uid: fact.rel_type_uid,
          rel_type_name: fact.rel_type_name,
          rh_object_uid: fact.rh_object_uid,
          rh_object_name: fact.rh_object_name,
          field: "general",
          message,
        };
      }),
    ].sort((a, b) => a.index - b.index);
    // A validator that failed outright keeps its own reason (#1265).
    const crashed = !validation.valid && !validation.errors?.length;
    const failed = new Set(errors.map((e) => e.index)).size;
    return {
      valid: false,
      message: `Batch validation failed: ${
        crashed
          ? validation.message
          : `${failed} of ${facts.length} facts failed validation`
      }`,
      validationErrors: errors as FactValidateBatchResult["validationErrors"],
    };
  };

  /**
   * The duplicates among `facts` where `visible` can see (#810), facts
   * compared by role (each relation's readings, as FactNames reads them).
   * Expects the names filled in. Runs on the scope's client when in one.
   */
  duplicatesOf = async (facts: any[], visible: Uid[] | null) =>
    findDuplicates(
      facts,
      visible,
      this.lookUp,
      await this.readingsOf(facts, visible),
    );

  /** Refuse writing `facts` if any is a duplicate, naming each (#810). */
  private refuseDuplicates = async (facts: any[], visible: Uid[] | null) =>
    assertNoDuplicates(
      facts,
      visible,
      this.lookUp,
      await this.readingsOf(facts, visible),
    );

  /**
   * How each relation of `facts` is read (FactNames' readings), for reading
   * them by role (`roleOneOnLeft`): duplicates (#810), relation trees
   * (#1186, #1358).
   */
  readingsOf = async (
    facts: any[],
    visible: Uid[] | null,
  ): Promise<Readings> => {
    const wordings = await this.factNames.relationWordings(facts, visible);
    return new Map(
      [...wordings].map(([relation, wording]) => [relation, wording.readings]),
    );
  };

  // A helper its callers hand their own SQL to (duplicates, relation
  // trees); each of them says what its rows are.
  private lookUp = (sql: string, params: unknown[]) =>
    this.graphService.execQuery<any>(sql, params);

  /**
   * The tree `uid` belongs to along `relationUid`, read by role, in the
   * caller's collections (#1358, `relationTreeOf`). The version readers and
   * Clarity2's value model read 1393 with it (`fact:getRelationTree`).
   */
  relationTree = (uid: Uid, relationUid: Uid, visible: Uid[]) =>
    relationTreeOf(this.lookUp, this.readingsOf, uid, relationUid, visible);

  /**
   * Pre-commit semantic check for reclassifying an individual to `newKindUid`.
   *
   * An individual already participates in lateral relations with other entities;
   * reclassifying it may invalidate the roles it plays in those relations. This
   * enumerates every lateral fact the individual is part of and re-validates it
   * with the individual treated as `newKindUid` (via the kindOverride thread on
   * `simpleValidateBinaryFact`). A fact is a violation only if the swap flips it
   * from valid → invalid — pre-existing bad data unrelated to the kind change is
   * ignored, so we report exactly "roles that would no longer be playable".
   *
   * Taxonomic rel types (1146 specialization, 1225 classification, 1726
   * qualification) are excluded — they are not role-playing relations, and the
   * 1225 classification is the very fact being swapped.
   *
   * #898 policy: the enumeration is GLOBAL (no collection filter) — a 1225
   * swap mutates the entity for everyone, so the role-break check must also
   * see facts the caller cannot. The caller-visible output stays scoped:
   * `violations` carries ONLY facts within `visibleCollections`
   * (collection_uid NULL = visible to all, matching the read-path SQL);
   * `restricted` flags that at least one violation lies OUTSIDE the caller's
   * visibility. Consumers MUST render the restricted case as a generic
   * privileges-style denial with zero detail — no fact UID, rel type,
   * collection reference, or violation count — so the deny is not an oracle
   * for the existence of unseen facts (see reclassificationValid).
   */
  validateReclassification = async (
    individualUid: Uid,
    newKindUid: Uid,
    visibleCollections: Uid[],
  ): Promise<{
    valid: boolean;
    restricted: boolean;
    violations: Array<{
      factUid: Uid;
      relTypeUid: Uid;
      relTypeName?: string;
      lhObjectUid: Uid;
      rhObjectUid: Uid;
      field?: string;
      message?: string;
    }>;
  }> => {
    const EXCLUDED_REL_TYPES = new Set<Uid>(["1146", "1225", "1726"]);

    // Fail CLOSED on a cold relation cone: getAllRelatedFacts keeps only facts
    // whose rel_type_uid is in allDescendantsOf(2850), so an empty cone would
    // silently hide every participation fact and wave the reclassification
    // through unchecked — the opposite of this method's guarantee (#892).
    const relationCone = await this.cacheService.allDescendantsOf("2850");
    if (!relationCone || relationCone.length === 0) {
      throw new Error(
        "reclassification validation unavailable: the relation cone cache " +
          "(allDescendantsOf 2850) is empty, so participation facts cannot be " +
          "enumerated — rebuild the Redis cone cache and retry",
      );
    }

    // GLOBAL enumeration (#898) — the validator sees everything; only the
    // reported detail below is scoped to the caller's visibleCollections.
    const facts = await this.getAllRelatedFactsImpl(individualUid, null);
    const lateral = facts.filter(
      (f: any) => !EXCLUDED_REL_TYPES.has(f.rel_type_uid),
    );

    const kindOverride = new Map<Uid, Uid>([[individualUid, newKindUid]]);

    const violations = [];
    let restricted = false;
    for (const fact of lateral) {
      const asNewKind = await this.validationService.simpleValidateBinaryFact(
        fact,
        kindOverride,
      );
      if (asNewKind.isValid) continue;

      // Only a reclassification violation if the fact was valid BEFORE the swap
      // — i.e. the break is caused by the kind change, not pre-existing bad data.
      const asCurrentKind =
        await this.validationService.simpleValidateBinaryFact(fact);
      if (!asCurrentKind.isValid) continue;

      // Redaction boundary (#898): a violation on a fact outside the caller's
      // visibility only sets the flag — its detail never enters `violations`.
      const isVisible =
        fact.collection_uid == null ||
        visibleCollections.includes(fact.collection_uid);
      if (!isVisible) {
        restricted = true;
        continue;
      }

      violations.push({
        factUid: fact.fact_uid,
        relTypeUid: fact.rel_type_uid,
        relTypeName: fact.rel_type_name,
        lhObjectUid: fact.lh_object_uid,
        rhObjectUid: fact.rh_object_uid,
        field: asNewKind.field,
        message: asNewKind.message,
      });
    }

    return {
      valid: violations.length === 0 && !restricted,
      restricted,
      violations,
    };
  };

  // Batch operations for cache building
  async getBatchFacts(
    skip: number,
    range: number,
    relTypeUids?: Uid[],
  ): Promise<{ facts: any[] }> {
    try {
      let query = getFactsBatch;
      let params: any[] = [skip, range];

      if (relTypeUids && relTypeUids.length > 0) {
        query = getFactsBatchOnRelationType;
        params = [relTypeUids, skip, range];
      }

      const result = await this.graphService.execQuery<Fact>(query, params);

      // PostgreSQL results are already in correct format
      return { facts: result };
    } catch (error) {
      this.logger.error("Error getting batch facts:", error);
      return { facts: [] };
    }
  }

  async getFactsCount(): Promise<number> {
    try {
      const result = await this.graphService.execQuery<{
        count?: number;
        total?: number;
        COUNT?: number;
      }>(getFactsCount, []);
      if (result && result.length > 0) {
        // PostgreSQL returns plain objects with direct property access
        const count = result[0].count || result[0].total || result[0].COUNT;
        const parsedCount = count ? Number(count) : 0;
        this.logger.debug(
          `getFactsCount: raw result=${JSON.stringify(result[0])}, parsed=${parsedCount}`,
        );
        return parsedCount;
      }
      this.logger.warn("getFactsCount: No results returned from query");
      return 0;
    } catch (error) {
      this.logger.error("Error getting facts count:", error);
      return 0;
    }
  }

  async getFilteredFactsCount(criteria: ExportFilterCriteria): Promise<number> {
    this.logger.log("Getting filtered facts count", {
      hasGelQuery: !!criteria["customGelQuery"],
    });

    // Default-deny (#1381): the count covers the caller's collections, which
    // the caller describes, so no collections counts nothing. Both queries
    // below would read an empty list as "every fact".
    if (
      !Array.isArray(criteria.collections) ||
      criteria.collections.length === 0
    ) {
      return 0;
    }

    // Check if we have a custom GEL query - use unified approach
    if (criteria["customGelQuery"] && criteria["customGelQuery"].trim()) {
      try {
        // Convert ExportFilterCriteria to ExportFilterOptions format
        const filterOptions = {
          collections: criteria.collections,
          dateRange: criteria.dateRange,
          creators: criteria.creators,
          factTypes: criteria.factTypes,
          maxRecords: criteria.maxRecords,
        };

        // Use the unified query approach with filters
        const result = await this.queryService.execute(
          criteria["customGelQuery"],
          filterOptions,
        );

        this.logger.log(
          `Unified GEL query with filters returned ${result.facts.length} facts`,
        );
        return result.facts.length;
      } catch (error) {
        this.logger.error("Unified GEL query execution failed:", error);
        // Fall through to traditional filtering
      }
    }

    // Traditional filtering (no GEL query or GEL query failed)
    const { query, parameters } = this.buildFilteredExportQuery(criteria);

    // Modify query to return count instead of full results
    // Remove SELECT, ORDER BY, and LIMIT clauses for count query
    const countQuery = query
      .replace(/SELECT[\s\S]*?FROM/, "SELECT COUNT(*)::int as total FROM")
      .replace(/ORDER BY[\s\S]*$/, "")
      .replace(/LIMIT\s+\$\d+/, "");

    // Remove the last parameter (maxRecords) since we removed the LIMIT clause
    const countParameters = parameters.slice(0, -1);

    try {
      const result = await this.graphService.execQuery<{ total: number }>(
        countQuery,
        countParameters,
      );

      if (!result || result.length === 0) {
        this.logger.warn("Count query returned no results, defaulting to 0");
        return 0;
      }

      const count = Number(result[0].total) || 0;
      this.logger.log(`Traditional filtering returned count: ${count}`);
      return count;
    } catch (error) {
      this.logger.error("Error executing count query:", error);
      return 0;
    }
  }

  /**
   * Generic function to get unique values from fact fields
   * @param fieldKey The base field name (e.g., 'author', 'rel_type', 'collection')
   * @param visibleCollections The caller's collections; global facts count too.
   *   An empty list answers nothing (default-deny, #1381).
   * @returns Array of unique values - strings for single fields, objects for uid/name pairs
   */
  async getUniqueFactValues(
    fieldKey: string,
    visibleCollections: Uid[],
  ): Promise<string[] | { uid: Uid; name: string }[]> {
    if (!Array.isArray(visibleCollections) || visibleCollections.length === 0) {
      return [];
    }

    try {
      // A field stored as a UID/name pair (rel_type: rel_type_uid and
      // rel_type_name) has no column of its own, so look for the pair first
      // (#1381: the relation-types list was always empty).
      const hasUidNamePair = await this.checkForUidNamePair(fieldKey);

      this.logger.debug(
        `getUniqueFactValues for '${fieldKey}': hasUidNamePair=${hasUidNamePair}`,
      );

      if (!hasUidNamePair) {
        const schemaQuery = `
          SELECT column_name
          FROM information_schema.columns
          WHERE table_name = 'facts'
            AND column_name = $1
        `;

        const fieldExists = await this.graphService.execQuery<{
          column_name: string;
        }>(schemaQuery, [fieldKey]);

        // If field doesn't exist at all, return empty array
        if (!fieldExists || fieldExists.length === 0) {
          this.logger.warn(
            `Field '${fieldKey}' does not exist in facts table, returning empty array`,
          );
          return [];
        }
      }

      if (hasUidNamePair) {
        // Query for UID/name pairs in PostgreSQL using parameterized query
        const query = `
          SELECT DISTINCT ${fieldKey}_uid as uid, ${fieldKey}_name as name
          FROM facts
          WHERE ${fieldKey}_uid IS NOT NULL
            AND ${fieldKey}_name IS NOT NULL
            AND ${fieldKey}_name != ''
            AND (collection_uid = ANY($1::text[]) OR collection_uid IS NULL)
          ORDER BY ${fieldKey}_name
        `;

        const result = await this.graphService.execQuery<{
          uid: Uid;
          name: string;
        }>(query, [visibleCollections]);

        return result.map((record) => {
          return {
            uid: record.uid,
            name: record.name,
          };
        });
      } else {
        // Query for single field values in PostgreSQL
        const query = `
          SELECT DISTINCT ${fieldKey} as value
          FROM facts
          WHERE ${fieldKey} IS NOT NULL AND ${fieldKey} != ''
            AND (collection_uid = ANY($1::text[]) OR collection_uid IS NULL)
          ORDER BY ${fieldKey}
        `;

        const result = await this.graphService.execQuery<{ value: string }>(
          query,
          [visibleCollections],
        );

        return result.map((record) => record.value);
      }
    } catch (error) {
      this.logger.error(
        `Error getting unique values for field '${fieldKey}':`,
        error,
      );
      return [];
    }
  }

  /**
   * Check if a field has both UID and name variants in the database
   */
  private async checkForUidNamePair(fieldKey: string): Promise<boolean> {
    // First check if the field exists in the table schema
    const schemaQuery = `
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'facts'
        AND (column_name = $1 OR column_name = $2 OR column_name = $3)
    `;

    try {
      const schemaResult = await this.graphService.execQuery<{
        column_name: string;
      }>(schemaQuery, [fieldKey, `${fieldKey}_uid`, `${fieldKey}_name`]);

      // Check if we have both _uid and _name variants
      const hasUid = schemaResult.some(
        (r) => r.column_name === `${fieldKey}_uid`,
      );
      const hasName = schemaResult.some(
        (r) => r.column_name === `${fieldKey}_name`,
      );

      return hasUid && hasName;
    } catch (error) {
      this.logger.error(
        `Error checking field existence for '${fieldKey}':`,
        error,
      );
      return false;
    }
  }

  private buildFilteredExportQuery(criteria: ExportFilterCriteria): {
    query: string;
    parameters: any;
  } {
    // Build WHERE clauses for filtering
    const whereClauses = [];
    const parameters: any[] = [];
    let paramIndex = 1;

    // Collection filtering: global facts count too, as the export itself
    // reads them (#1381)
    if (criteria.collections && criteria.collections.length > 0) {
      whereClauses.push(
        `(collection_uid = ANY($${paramIndex}::text[]) OR collection_uid IS NULL)`,
      );
      parameters.push(criteria.collections);
      paramIndex++;
    }

    // Date range filtering
    if (criteria.dateRange) {
      if (criteria.dateRange.start) {
        whereClauses.push(`created_at >= $${paramIndex}`);
        parameters.push(criteria.dateRange.start);
        paramIndex++;
      }
      if (criteria.dateRange.end) {
        whereClauses.push(`created_at <= $${paramIndex}`);
        parameters.push(criteria.dateRange.end);
        paramIndex++;
      }
    }

    // Creator filtering
    if (criteria.creators && criteria.creators.length > 0) {
      whereClauses.push(`author = ANY($${paramIndex}::text[])`);
      parameters.push(criteria.creators);
      paramIndex++;
    }

    // Fact type filtering
    if (criteria.factTypes && criteria.factTypes.length > 0) {
      whereClauses.push(`rel_type_uid = ANY($${paramIndex}::text[])`);
      parameters.push(criteria.factTypes);
      paramIndex++;
    }

    // Build the complete query for PostgreSQL
    const whereClause =
      whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

    const query = `
      SELECT
        fact_uid,
        lh_object_uid,
        lh_object_name,
        rel_type_uid,
        rel_type_name,
        rh_object_uid,
        rh_object_name,
        created_at,
        author as created_by,
        collection_name
      FROM facts
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${paramIndex}
    `;

    parameters.push(criteria.maxRecords || 10000);

    return { query, parameters };
  }

  /**
   * Create a fact establishing a relationship between two entities
   * Assumes entities are already grounded (have definitive facts)
   */
  async relateByTriple(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    rh_object_uid: Uid,
    additionalFields: Partial<Fact> | undefined,
    scope: DeleteScope | null,
  ): Promise<Fact> {
    // The caller's scope (#1102) is checked against the target collection
    // before anything is looked up.
    await this.assertCreatesAllowed(
      [
        {
          lh_object_uid,
          rel_type_uid,
          rh_object_uid,
          collection_uid: additionalFields?.collection_uid,
        },
      ],
      scope,
    );

    // Check if fact already exists with this triple, where the caller can
    // see it (#1102): one in an unseen collection is neither returned nor
    // revealed, and the caller's own fact is written instead. A null scope
    // (internal callers only) looks everywhere.
    const existingFactQuery = `
      SELECT *
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND rh_object_uid = $3
        AND ($4::text[] IS NULL
          OR collection_uid = ANY($4)
          OR collection_uid IS NULL)
      LIMIT 1
    `;

    const existingFact = await this.graphService.execQuery<Fact>(
      existingFactQuery,
      [
        lh_object_uid,
        rel_type_uid,
        rh_object_uid,
        scope ? scope.visibleCollections : null,
      ],
    );

    if (existingFact && existingFact.length > 0) {
      // Fact already exists, return it
      return this.normalizeFactResult(existingFact[0]);
    }

    // Validate entities exist (have definitive facts) and extract names
    // Write-path: use _internal to bypass collection scoping
    const lhEntity =
      await this.gellishBaseService._getDefinitiveFactsInternal(lh_object_uid);
    const rhEntity =
      await this.gellishBaseService._getDefinitiveFactsInternal(rh_object_uid);
    const relTypeEntity =
      await this.gellishBaseService._getDefinitiveFactsInternal(rel_type_uid);

    if (!lhEntity || lhEntity.length === 0) {
      throw new Error(
        `Left-hand entity ${lh_object_uid} not found or not grounded`,
      );
    }
    if (!rhEntity || rhEntity.length === 0) {
      throw new Error(
        `Right-hand entity ${rh_object_uid} not found or not grounded`,
      );
    }
    if (!relTypeEntity || relTypeEntity.length === 0) {
      throw new Error(
        `Relation type ${rel_type_uid} not found or not grounded`,
      );
    }

    // Extract entity names from definitive facts
    const lh_object_name = lhEntity[0].lh_object_name || "";
    const rh_object_name = rhEntity[0].lh_object_name || "";
    const rel_type_name = relTypeEntity[0].lh_object_name || "";

    const [fact_uid] = await this.uidService.reserveFactUID(1);

    // Build the final fact object with all fields and sensible defaults
    const finalFact = {
      fact_uid,
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      lh_object_name,
      rh_object_name,
      rel_type_name,
      partial_definition: "",
      full_definition: "",
      collection_uid: null,
      collection_name: "",
      language_uid: null,
      language: "",
      approval_status: "accepted",
      author: null,
      reference: null,
      sequence: null,
      lh_context_uid: null,
      lh_context_name: "",
      lh_role_uid: null,
      lh_role_name: "",
      lh_cardinalities: "",
      rh_role_uid: null,
      rh_role_name: "",
      rh_cardinalities: "",
      uom_uid: null,
      uom_name: "",
      remarks: "",
      successor_uid: null,
      effective_from: null,
      latest_update: "",
      validity_context_uid: null,
      validity_context_name: "",
      intention: "",
      // Gellish columns 13 and 6 (#1453): only when stated
      creator_uid: null as Uid | null,
      author_uid: null as Uid | null,
      ...additionalFields, // Client-provided values override defaults
    };

    finalFact.collection_name = await this.collectionNameOf(
      finalFact.collection_uid,
    );
    Object.assign(finalFact, this.languageOf(finalFact));

    // A start of validity only when stated, or now for a new 1146/1726
    // (#1451); the date of latest change is the write time.
    const writtenAt = new Date().toISOString();
    finalFact.effective_from = startOfValidity(finalFact, writtenAt);
    finalFact.latest_update =
      statedTimestamp(finalFact.latest_update) ?? writtenAt;

    await this.factNames.complete(
      [finalFact],
      scope?.visibleCollections ?? null,
    );
    // The same fact the other way round (or written meanwhile) is refused;
    // the same way round was answered above.
    await this.refuseDuplicates([finalFact], scope?.visibleCollections ?? null);

    // Create the fact with PostgreSQL
    const params = [
      finalFact.fact_uid,
      finalFact.lh_object_uid,
      finalFact.rh_object_uid,
      finalFact.rel_type_uid,
      finalFact.lh_object_name,
      finalFact.rh_object_name,
      finalFact.rel_type_name,
      finalFact.partial_definition,
      finalFact.full_definition,
      finalFact.collection_uid,
      finalFact.collection_name,
      finalFact.language_uid,
      finalFact.language,
      finalFact.approval_status,
      finalFact.author,
      finalFact.reference,
      finalFact.sequence,
      finalFact.lh_context_uid,
      finalFact.lh_context_name,
      finalFact.lh_role_uid,
      finalFact.lh_role_name,
      finalFact.lh_cardinalities,
      finalFact.rh_role_uid,
      finalFact.rh_role_name,
      finalFact.rh_cardinalities,
      finalFact.uom_uid,
      finalFact.uom_name,
      finalFact.remarks,
      finalFact.successor_uid,
      finalFact.effective_from,
      finalFact.latest_update,
      finalFact.validity_context_uid,
      finalFact.validity_context_name,
      finalFact.intention,
      finalFact.creator_uid ?? null,
      finalFact.author_uid ?? null,
    ];

    const result = await this.graphService.execWriteQuery<StoredFactRow>(
      createFact,
      params,
    );

    if (!result || result.length === 0) {
      throw new Error("Failed to create relationship fact");
    }

    const newFact = result[0];
    await this.cacheService.reconcile(taxonomyLhUids([newFact]));
    this.thingChanges?.factsCreated([newFact]);

    return this.normalizeFactResult(newFact);
  }

  /**
   * Delete a fact by triple (lh_object_uid, rel_type_uid, rh_object_uid)
   * Looks up the fact_uid internally
   */
  async unrelateByTriple(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    rh_object_uid: Uid,
    scope: DeleteScope | null,
  ): Promise<{
    success: boolean;
    fact_uid?: Uid;
    message: string;
    matches?: Array<{
      fact_uid: Uid;
      lh_object_name: string;
      rel_type_name: string;
      rh_object_name: string;
    }>;
  }> {
    // Find the fact by triple. With a scope, only facts the caller can see
    // are candidates, so a hidden duplicate can't shadow a visible one.
    const query = `
      SELECT fact_uid, lh_object_name, rel_type_name, rh_object_name
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid = $2
        AND rh_object_uid = $3
        AND ($4::text[] IS NULL
             OR collection_uid = ANY($4)
             OR collection_uid IS NULL)
      ORDER BY ${byFactUid()}
    `;

    const result = await this.graphService.execQuery<
      Pick<
        Fact,
        "fact_uid" | "lh_object_name" | "rel_type_name" | "rh_object_name"
      >
    >(query, [
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      scope === null ? null : scope.visibleCollections,
    ]);

    const notFound = {
      success: false,
      message: `No fact found with triple (${lh_object_uid}, ${rel_type_uid}, ${rh_object_uid})`,
    };

    if (!result || result.length === 0) {
      return notFound;
    }

    // Several facts share the triple (#810): which one goes is the caller's
    // choice, by fact UID, never an arbitrary pick. A name fact (a thing
    // related to itself) shares its triple with every other name of the
    // thing, so its name tells them apart.
    if (result.length > 1) {
      const matches = result.map((row: any) => ({
        fact_uid: row.fact_uid,
        lh_object_name: row.lh_object_name ?? "",
        rel_type_name: row.rel_type_name ?? "",
        rh_object_name: row.rh_object_name ?? "",
      }));
      return {
        success: false,
        message:
          `${matches.length} facts match (${lh_object_uid}, ${rel_type_uid}, ${rh_object_uid}); ` +
          `delete the one you mean by its fact UID: ` +
          matches
            .map(
              (m) =>
                `${m.fact_uid} (${m.lh_object_name} ${m.rel_type_name} ${m.rh_object_name})`,
            )
            .join(", "),
        matches,
      };
    }

    const fact_uid = result[0].fact_uid;

    // Delete the fact; `false` means it vanished or is unseen
    const deleted = await this.deleteFact(fact_uid, scope);
    if (!deleted) {
      return notFound;
    }

    return {
      success: true,
      fact_uid,
      message: `Successfully deleted fact ${fact_uid}`,
    };
  }
}

/**
 * The triple an update would leave, when it changes the fact's lh, rel or rh
 * (`set` is `columnsToWrite`), else null: only such a change can cut a thing
 * off from the root (#1073).
 */
function movedTriple(
  before: Record<string, unknown>,
  set: Record<string, unknown>,
): AddedTriple | null {
  const columns = ["lh_object_uid", "rel_type_uid", "rh_object_uid"] as const;
  // UIDs are text and compare as text (a `#` number's included).
  const changed = columns.some(
    (column) => column in set && set[column] !== before[column],
  );
  if (!changed) return null;
  const value = (column: (typeof columns)[number]) =>
    (column in set ? set[column] : before[column]) as Uid;
  return {
    lh_object_uid: value("lh_object_uid"),
    rel_type_uid: value("rel_type_uid"),
    rh_object_uid: value("rh_object_uid"),
  };
}
