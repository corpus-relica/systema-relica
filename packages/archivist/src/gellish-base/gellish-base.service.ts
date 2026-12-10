import {
  EntitiesMetadataMessageSchema,
  EntitiesMetadataResult,
  EntityMetadata,
} from "@relica/websocket-contracts";
import {
  ENTITY_METADATA_DEPTH_QUERY,
  ENTITY_METADATA_QUERY,
} from "./entity-metadata.query";
import {
  OCCURRENCE_UID,
  PHYSICAL_OBJECT_UID,
  ROLE_UID,
  ASPECT_UID,
  INFORMATION_UID,
  RELATION_UID,
  STATE_UID,
} from "../bootstrapping";

import { Injectable, Logger, Inject, forwardRef } from "@nestjs/common";
import { GraphServicePg } from "../graph/graph.service.pg";
import type { StoredFactRow } from "../graph/fact-row";
import { CacheService, TAXONOMY_REL_TYPES } from "../cache/cache.service";
import { byFactUid, byUid } from "../graph/uid-order";
import {
  compareUids,
  Fact,
  FORWARD_PHRASE,
  REQUIRES_ROLE_1,
  REQUIRES_ROLE_2,
  ROLE_GRANT,
  Uid,
} from "@relica/types";
import { FactNames } from "../fact/fact-names";
import { roleOneOnLeft, type Readings } from "../fact/duplicates";

/** A row of the entity metadata queries (`entity-metadata.query.ts`). */
interface EntityMetadataRow {
  uid: Uid;
  nature: EntityMetadata["nature"];
  /** 1-based place in the roots sent as $3; null when no root is reached. */
  category_index: number | null;
  /** Only the depth query answers it. */
  depth?: number | null;
}

/** The columns the synonym query selects. */
type SynonymRow = Pick<
  Fact,
  | "fact_uid"
  | "lh_object_uid"
  | "lh_object_name"
  | "rel_type_uid"
  | "rel_type_name"
  | "rh_object_uid"
  | "rh_object_name"
  | "partial_definition"
  | "full_definition"
  | "collection_uid"
  | "collection_name"
>;

/** The columns `getDefinitiveFactsBatch` selects. */
type DefinitiveFactRow = SynonymRow &
  Pick<
    Fact,
    "language_uid" | "language" | "approval_status" | "author" | "reference"
  >;

/**
 * PostgreSQL implementation of GellishBaseService (now the default)
 */
@Injectable()
export class GellishBaseService {
  private readonly logger = new Logger(GellishBaseService.name);

  constructor(
    private readonly graphService: GraphServicePg,
    @Inject(forwardRef(() => CacheService))
    private readonly cacheService: CacheService,
  ) {}

  ////////////////////////////////////////////////////////////////////////////////
  // Read Operations
  ////////////////////////////////////////////////////////////////////////////////

  /**
   * Nature and category of each thing, from the caller's facts. With
   * `depth`, also how many steps it stands below its category root (#1401);
   * only the graph asks, so other callers keep the cheaper query.
   */
  async getEntitiesMetadata(
    uids: Uid[],
    visibleCollections: Uid[],
    { depth = false }: { depth?: boolean } = {},
  ): Promise<EntitiesMetadataResult> {
    const input = EntitiesMetadataMessageSchema.parse({
      uids,
      visibleCollections,
      withDepth: depth,
    });
    const uniqueUids = [...new Set(input.uids)];
    if (!uniqueUids.length || !input.visibleCollections.length)
      return { entities: [] };
    // Existing most-specific category precedence, also across multiple classifiers.
    const roots = [
      PHYSICAL_OBJECT_UID,
      ROLE_UID,
      INFORMATION_UID,
      ASPECT_UID,
      OCCURRENCE_UID,
      STATE_UID,
      RELATION_UID,
    ];
    const categories: EntityMetadata["category"][] = [
      "physical-object",
      "role",
      "information",
      "aspect",
      "occurrence",
      "state",
      "relation",
    ];
    const rows = await this.graphService.execQuery<EntityMetadataRow>(
      input.withDepth ? ENTITY_METADATA_DEPTH_QUERY : ENTITY_METADATA_QUERY,
      [uniqueUids, input.visibleCollections, roots],
    );
    const byUid = new Map<Uid, EntityMetadata>(
      rows.map((row) => {
        const uid = row.uid;
        return [
          uid,
          {
            uid,
            nature: row.nature,
            category:
              row.nature === "anything" || row.category_index == null
                ? "anything"
                : categories[Number(row.category_index) - 1],
            ...(input.withDepth &&
              row.depth != null && { depth: Number(row.depth) }),
          },
        ];
      }),
    );
    return {
      entities: uniqueUids
        .filter((uid) => byUid.has(uid))
        .map((uid) => byUid.get(uid)!),
    };
  }

  getSpecializationHierarchy = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return { facts: [], entities: [] };
    return this._getSpecializationHierarchyImpl(uid, visibleCollections);
  };

  _getSpecializationHierarchyInternal = async (uid: Uid) => {
    return this._getSpecializationHierarchyImpl(uid, null);
  };

  private _getSpecializationHierarchyImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const classFact = await this._getClassificationFactImpl(
      uid,
      visibleCollections,
    );

    if (classFact.length > 0) {
      uid = classFact[0].rh_object_uid;
    }

    const entitiesSet = new Set();
    const entities = [];

    const lineage = await this.cacheService.lineageOf(uid);

    // Each step up is drawn with the relations the lineage is built from
    // (1146 and 1726): a value's step to its kind is a 1726 fact (#959).
    const facts = await lineage.reduce(async (accPromise, uid) => {
      const acc = await accPromise;
      const stepFacts = await this._getTaxonomyFactsImpl(
        uid,
        visibleCollections,
      );
      return acc.concat(stepFacts);
    }, Promise.resolve([]));

    if (classFact.length > 0) {
      facts.unshift(classFact[0]);
    }

    facts.forEach((fact) => {
      const lh_uid = fact.lh_object_uid;
      const rh_uid = fact.rh_object_uid;
      if (lh_uid && !entitiesSet.has(lh_uid)) {
        entitiesSet.add(lh_uid);
        entities.push({ uid: lh_uid });
      }
      if (rh_uid && !entitiesSet.has(rh_uid)) {
        entitiesSet.add(rh_uid);
        entities.push({ uid: rh_uid });
      }
    });

    return { facts, entities };
  };

  getSH = async (uid: Uid) => {
    const result = await this._getSpecializationHierarchyInternal(uid);

    if (result.facts.length === 0) {
      return [];
    }

    return result.facts.map((item) => {
      return [item.lh_object_uid, item.rel_type_uid, item.rh_object_uid];
    });
  };

  getEntities = async (
    uids: Uid[],
    visibleCollections: Uid[] | null = null,
  ) => {
    if (visibleCollections !== null && visibleCollections.length === 0)
      return [];

    // PostgreSQL query to get entities
    const query = `
      SELECT DISTINCT
        uid,
        name
      FROM (
        SELECT DISTINCT lh_object_uid as uid, lh_object_name as name
        FROM facts
        WHERE lh_object_uid = ANY($1::text[])
        AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
        UNION
        SELECT DISTINCT rh_object_uid as uid, rh_object_name as name
        FROM facts
        WHERE rh_object_uid = ANY($1::text[])
        AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
      ) as entities
    `;

    const result = await this.graphService.execQuery<{
      uid: Uid;
      name: string;
    }>(query, [uids, visibleCollections]);

    if (result.length === 0) {
      return null;
    }

    // For each entity, get descendants from Redis cache, keeping the order of
    // the input UIDs
    const entityMap = new Map();
    await Promise.all(
      result.map(async (record) => {
        const entityUid = record.uid;
        const descendants = await this.cacheService.allDescendantsOf(entityUid);
        entityMap.set(entityUid, { uid: entityUid, descendants });
      }),
    );

    // Return in the order of the input UIDs
    return uids
      .map((uid) => entityMap.get(uid))
      .filter((entity) => entity !== undefined);
  };

  getSpecializationFact = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    return this._getSpecializationFactImpl(uid, visibleCollections);
  };

  _getSpecializationFactInternal = async (uid: Uid) => {
    return this._getSpecializationFactImpl(uid, null);
  };

  /**
   * The facts that put `uid` in the taxonomy: its 1146 and 1726 facts, the
   * relations the cached lineage reads (TAXONOMY_REL_TYPES), in scope.
   */
  private _getTaxonomyFactsImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    return this.graphService.execQuery<Fact>(
      `
      SELECT * FROM facts
      WHERE lh_object_uid = $1
      AND rel_type_uid = ANY($2::text[])
      AND ($3::text[] IS NULL OR collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
    `,
      [uid, TAXONOMY_REL_TYPES, visibleCollections],
    );
  };

  private _getSpecializationFactImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const query = `
      SELECT * FROM facts
      WHERE lh_object_uid = $1
      AND rel_type_uid = '1146'
      AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
    `;

    const result = await this.graphService.execQuery<Fact>(query, [
      uid,
      visibleCollections,
    ]);

    if (result.length === 0) {
      return [];
    }

    return result;
  };

  getSpecializationFacts = async (
    uids: Uid | Uid[],
    visibleCollections: Uid[] | null = null,
  ) => {
    if (visibleCollections !== null && visibleCollections.length === 0)
      return [];

    if (Array.isArray(uids) && uids.length === 0) {
      return [];
    } else if (!Array.isArray(uids) && uids === undefined) {
      return [];
    } else if (!Array.isArray(uids)) {
      uids = [uids];
    }

    const result = (
      await Promise.all(
        uids.map(async (uid) => {
          const result = await this._getSpecializationFactImpl(
            uid,
            visibleCollections,
          );
          return result;
        }),
      )
    ).filter((x) => x.length > 0);

    return result.reduce((acc, curr) => {
      return acc.concat(curr);
    }, []);
  };

  getQualificationFact = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    return this._getQualificationFactImpl(uid, visibleCollections);
  };

  _getQualificationFactInternal = async (uid: Uid) => {
    return this._getQualificationFactImpl(uid, null);
  };

  private _getQualificationFactImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const query = `
      SELECT * FROM facts
      WHERE lh_object_uid = $1
      AND rel_type_uid = '1726'
      AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
    `;

    const result = await this.graphService.execQuery<Fact>(query, [
      uid,
      visibleCollections,
    ]);

    if (result.length === 0) {
      return [];
    }

    return result;
  };

  getQualifications = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    const query = `
      SELECT * FROM facts
      WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
      AND rel_type_uid = '1726'
      AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
    `;

    const result = await this.graphService.execQuery<Fact>(query, [
      uid,
      visibleCollections,
    ]);

    if (result.length === 0) {
      return [];
    }

    return result;
  };

  getClassificationFact = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    return this._getClassificationFactImpl(uid, visibleCollections);
  };

  _getClassificationFactInternal = async (uid: Uid) => {
    return this._getClassificationFactImpl(uid, null);
  };

  private _getClassificationFactImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const query = `
      SELECT * FROM facts
      WHERE lh_object_uid = $1
      AND rel_type_uid = '1225'
      AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
    `;

    const result = await this.graphService.execQuery<Fact>(query, [
      uid,
      visibleCollections,
    ]);

    if (result.length === 0) {
      return [];
    }

    return result;
  };

  getClassificationFacts = async (uids: Uid[]) => {
    const preres = await Promise.all(
      uids.map(async (uid) => {
        const result = await this._getClassificationFactInternal(uid);
        return result;
      }),
    );
    const res = preres.reduce((acc, curr) => {
      return acc.concat(curr);
    }, []);
    return res;
  };

  /**
   * Get all grounding facts (specialization, classification, qualification)
   * for a set of UIDs in a single query. Used by the query engine to resolve
   * variable display names efficiently.
   */
  getGroundingFacts = async (uids: Uid[]) => {
    if (uids.length === 0) return [];

    const query = `
      SELECT * FROM facts
      WHERE lh_object_uid = ANY($1::text[])
        AND rel_type_uid IN ('1146', '1225', '1726')
    `;

    const result = await this.graphService.execQuery<Fact>(query, [uids]);
    return result;
  };

  /**
   * Find an entity by its classification and name (case-insensitive).
   * Used for scalar value deduplication to avoid creating duplicate entities.
   *
   * @param relationUid - Classification relation UID (e.g., 1225 for kinds, 1726 for aspects)
   * @param typeUid - Type UID that the entity should be classified under
   * @param name - Entity name to search for (case-insensitive)
   * @returns The entity UID if found, undefined otherwise
   */
  findEntityByClassificationAndName = async (
    relationUid: Uid,
    typeUid: Uid,
    name: string,
  ): Promise<Uid | undefined> => {
    const query = `
      SELECT lh_object_uid FROM facts
      WHERE rel_type_uid = $1
        AND rh_object_uid = $2
        AND LOWER(lh_object_name) = LOWER($3)
      LIMIT 1
    `;

    const result = await this.graphService.execQuery<{ lh_object_uid: Uid }>(
      query,
      [relationUid, typeUid, name],
    );

    if (result.length === 0) {
      return undefined;
    }

    return result[0].lh_object_uid;
  };

  getCategory = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return "anything";
    return this._getCategoryImpl(uid, visibleCollections);
  };

  _getCategoryInternal = async (uid: Uid) => {
    return this._getCategoryImpl(uid, null);
  };

  private _getCategoryImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    // Is this an individual or a kind?
    const classificationFact = await this._getClassificationFactImpl(
      uid,
      visibleCollections,
    );
    if (classificationFact.length > 0) {
      uid = classificationFact[0].rh_object_uid;
    }

    const physicalObjectSubtypes =
      await this.cacheService.allDescendantsOf(PHYSICAL_OBJECT_UID);
    const roleSubtypes = await this.cacheService.allDescendantsOf(ROLE_UID);
    const informationSubtypes =
      await this.cacheService.allDescendantsOf(INFORMATION_UID);
    const aspectSubtypes = await this.cacheService.allDescendantsOf(ASPECT_UID);
    const relationSubtypes =
      await this.cacheService.allDescendantsOf(RELATION_UID);
    const occurrenceSubtypes =
      await this.cacheService.allDescendantsOf(OCCURRENCE_UID);
    const stateSubtypes = await this.cacheService.allDescendantsOf(STATE_UID);

    // allDescendantsOf returns descendants EXCLUDING the root itself, so a root
    // entity is absent from its own cone. Match the root explicitly so the six
    // quintessential roots resolve to their own category (#828) instead of
    // leaking up the hierarchy (occurrence→state, state→relation, role→aspect)
    // or falling through to 'anything' (physical object, relation, aspect).
    const isUnderRoot = (rootUid: Uid, cone: Uid[]) =>
      uid === rootUid || cone.includes(uid);

    // This precedence is mirrored by CATEGORY_PRECEDENCE
    // (linearization/parent-order.ts), which orders lineage parents so that
    // dispatch reaches this same category's root first (#1059). Keep them in step.
    //
    // Order matters: most-specific-first. The actual hierarchy is
    // occurrence (193671) ⊂ state (790123) ⊂ relation (2850), so an occurrence
    // is also a state-descendant and a state is also a relation-descendant.
    // Checking occurrence before state before relation peels each off correctly:
    // occurrences → 'occurrence', states → 'state', other relations → 'relation'.
    // Likewise role (160170) AND information (970002) are both ⊂ aspect (790229),
    // so both must be checked BEFORE aspect or they collapse to 'aspect'. Role and
    // information cones are disjoint (neither contains the other), so their relative
    // order is irrelevant (#866).
    if (isUnderRoot(PHYSICAL_OBJECT_UID, physicalObjectSubtypes)) {
      return "physical object";
    } else if (isUnderRoot(ROLE_UID, roleSubtypes)) {
      return "role";
    } else if (isUnderRoot(INFORMATION_UID, informationSubtypes)) {
      return "information";
    } else if (isUnderRoot(ASPECT_UID, aspectSubtypes)) {
      return "aspect";
    } else if (isUnderRoot(OCCURRENCE_UID, occurrenceSubtypes)) {
      return "occurrence";
    } else if (isUnderRoot(STATE_UID, stateSubtypes)) {
      return "state";
    } else if (isUnderRoot(RELATION_UID, relationSubtypes)) {
      return "relation";
    } else {
      return "anything";
    }
  };

  getSynonyms = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    return this._getSynonymsImpl(uid, visibleCollections);
  };

  _getSynonymsInternal = async (uid: Uid) => {
    return this._getSynonymsImpl(uid, null);
  };

  private _getSynonymsImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const query = `
      SELECT
        fact_uid,
        lh_object_uid,
        lh_object_name,
        rel_type_uid,
        rel_type_name,
        rh_object_uid,
        rh_object_name,
        partial_definition,
        full_definition,
        collection_uid,
        collection_name
      FROM facts
      WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
      AND rel_type_uid = '1981'
      AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
      ORDER BY ${byFactUid()}
    `;

    const result = await this.graphService.execQuery<SynonymRow>(query, [
      uid,
      visibleCollections,
    ]);

    if (result.length > 0) {
      return result.map((row) => ({
        fact_uid: row.fact_uid,
        lh_object_uid: row.lh_object_uid,
        lh_object_name: row.lh_object_name,
        rel_type_uid: row.rel_type_uid,
        rel_type_name: row.rel_type_name,
        rh_object_uid: row.rh_object_uid,
        rh_object_name: row.rh_object_name,
        partial_definition: row.partial_definition,
        full_definition: row.full_definition,
        collection_uid: row.collection_uid,
        collection_name: row.collection_name,
      }));
    }

    return result;
  };

  getInverses = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    return this._getInversesImpl(uid, visibleCollections);
  };

  _getInversesInternal = async (uid: Uid) => {
    return this._getInversesImpl(uid, null);
  };

  private _getInversesImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const query = `
      SELECT * FROM facts
      WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
      AND rel_type_uid = '1986'
      AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
    `;

    const result = await this.graphService.execQuery<Fact>(query, [
      uid,
      visibleCollections,
    ]);
    return result;
  };

  /**
   * The roles a kind (or one of its supertypes below "anything") is granted,
   * as player-first rows (see getPossibleRolePlayers), by fact UID. Unscoped:
   * for `getFactsAboutKind` only.
   */
  getPossibleRoles = async (uid: Uid) => {
    const lineage = await this.cacheService.lineageOf(uid);
    const levels = (lineage.length > 0 ? lineage : [uid]).filter(
      (level) => level !== "730000",
    );
    const stored = await this.graphService.execQuery<Fact>(
      `
      SELECT * FROM facts
      WHERE rel_type_uid = ANY($2::text[])
      AND (lh_object_uid = ANY($1::text[]) OR rh_object_uid = ANY($1::text[]))
    `,
      [levels, await this.grantRelations()],
    );
    const grants = await this.playerFirst(stored);
    return grants
      .filter((fact) => levels.includes(fact.lh_object_uid))
      .sort((a, b) => compareUids(a.fact_uid, b.fact_uid));
  };

  getPartialDefs = async (uid: Uid) => {
    // Use recursive CTE to traverse up the specialization hierarchy
    const query = `
      WITH RECURSIVE hierarchy AS (
        -- Base case: start with the given entity
        SELECT
          fact_uid,
          lh_object_uid,
          rh_object_uid,
          partial_definition,
          lh_object_uid as source_uid,
          0 as level
        FROM facts
        WHERE lh_object_uid = $1
          AND rel_type_uid = '1146'
          AND partial_definition IS NOT NULL

        UNION ALL

        -- Recursive case: traverse up the hierarchy
        SELECT
          f.fact_uid,
          f.lh_object_uid,
          f.rh_object_uid,
          f.partial_definition,
          f.lh_object_uid as source_uid,
          h.level + 1
        FROM facts f
        JOIN hierarchy h ON f.lh_object_uid = h.rh_object_uid
        WHERE f.rel_type_uid = '1146'
          AND f.partial_definition IS NOT NULL
          AND h.rh_object_uid != '730000'  -- Stop at 'anything'
      )
      SELECT
        source_uid as "sourceUID",
        partial_definition as "partialDef"
      FROM hierarchy
      ORDER BY level;
    `;

    const result = await this.graphService.execQuery<{
      sourceUID: Uid;
      partialDef: string;
    }>(query, [uid]);
    return result;
  };

  /**
   * A relation's base phrases (6066, Gellish 2020, #17), lowest fact UID
   * first: how its facts read role 1 first ("is classified as a").
   * Unscoped, like the other names `getNamesWithInverses` reads.
   */
  _getBasePhrasesInternal = async (uid: Uid): Promise<string[]> => {
    const rows = await this.graphService.execQuery<{ lh_object_name: string }>(
      `SELECT lh_object_name FROM facts
        WHERE lh_object_uid = $1 AND rh_object_uid = $1
          AND rel_type_uid = '${FORWARD_PHRASE}'
        ORDER BY ${byFactUid()}`,
      [uid],
    );
    return rows.map((row) => row.lh_object_name);
  };

  getNames = async (uid: Uid): Promise<string[]> => {
    const result = await this.getNamesWithInverses(uid);
    return result.allNames;
  };

  /**
   * Get all names for a UID, including inverse names.
   * Returns both the flat list and a set of inverse names for direction detection.
   */
  getNamesWithInverses = async (
    uid: Uid,
  ): Promise<{
    allNames: string[];
    inverseNames: Set<string>;
  }> => {
    const specFact = await this._getSpecializationFactInternal(uid);
    const specFactNames = specFact.map((x) => x.lh_object_name);
    const classFact = await this._getClassificationFactInternal(uid);
    const classFactNames = classFact.map((x) => x.lh_object_name);
    const synonyms = await this._getSynonymsInternal(uid);
    const synonymsNames = synonyms.map((x) => x.lh_object_name);
    const basePhraseNames = await this._getBasePhrasesInternal(uid);
    // Also check qualification facts (1726) — entities like qualitative aspects
    // are only named via 1726 relations, not 1146/1225/1981
    const qualFacts = await this.graphService.execQuery<Fact>(
      `SELECT * FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1726'`,
      [uid],
    );
    const qualFactNames = (qualFacts ?? []).map((x) => x.lh_object_name);

    // Get inverse names (1986) — the inverse phrase for relations
    // A 1986 fact is structured as: lh_name "is an inverse of" rh_name
    // Both lh_object_uid and rh_object_uid typically equal the relation UID.
    // The lh_object_name is the inverse phrase, rh_object_name is the forward phrase.
    const inverseFacts = await this._getInversesInternal(uid);
    const inverseNamesList: string[] = [];
    for (const fact of inverseFacts) {
      if (fact.lh_object_name && fact.lh_object_name !== fact.rh_object_name) {
        inverseNamesList.push(fact.lh_object_name);
      }
    }

    // A thing's own defining names first, then a relation's base phrases,
    // then its synonyms: callers take [0] as THE name, and a value (1726
    // only) with a synonym was named by the synonym ("francais" for French,
    // 376 values on dev, #1269).
    const forwardNames = [
      ...specFactNames,
      ...classFactNames,
      ...qualFactNames,
      ...basePhraseNames,
      ...synonymsNames,
    ];
    const inverseNames = new Set(inverseNamesList);
    const allNames = [...forwardNames, ...inverseNamesList];

    return { allNames, inverseNames };
  };

  getRequiredRole = async (relationUID: Uid, roleIndex: number) => {
    const specH = await this._getSpecializationHierarchyInternal(relationUID);

    // Required role 1 (5944) or role 2 (5945), Gellish 2020 (#16)
    const relTypeUid: Uid = roleIndex === 1 ? REQUIRES_ROLE_1 : REQUIRES_ROLE_2;

    let i = 0;
    let result: Fact[] = [];
    // NB: bound is `< length` (not `length - 1`) so the TOPMOST ancestor is
    // queried — a role declared only high up (e.g. on the relation root) was
    // previously skipped, returning null (and crashing validation.service which
    // does not null-check the result). #841.
    while (i < specH.facts.length && result.length === 0) {
      const fact = specH.facts[i];

      const query = `
        SELECT * FROM facts
        WHERE lh_object_uid = $1
        AND rel_type_uid = $2
      `;

      result = await this.graphService.execQuery<Fact>(query, [
        fact.lh_object_uid,
        relTypeUid,
      ]);
      i++;
    }

    if (result.length === 0) {
      return null;
    }

    return result[0];
  };

  getRequiredRole1 = async (relationUID: Uid) => {
    return await this.getRequiredRole(relationUID, 1);
  };

  getRequiredRole2 = async (relationUID: Uid) => {
    return await this.getRequiredRole(relationUID, 2);
  };

  /**
   * Resolve a relation kind's EFFECTIVE required roles (#841).
   *
   * Walks the relation's 1146 specialization hierarchy closest-first and, for
   * role-1 (5944) and role-2 (5945) INDEPENDENTLY, takes the closest ancestor
   * that declares the role — so role-1 and role-2 may resolve from DIFFERENT
   * ancestors at different heights. Returns a clean shape: the resolved role
   * kind (uid + name) plus `definedOn` (the ancestor uid that declared it).
   *
   * Additive — does NOT disturb getRequiredRole1/2, whose raw-fact-row return
   * is the contract relied on by validation.service + fact.service. Unscoped
   * like its siblings: required roles are ontological invariants on relation
   * kinds, not user-collection data.
   */
  getRequiredRoles = async (
    relationUID: Uid,
  ): Promise<{
    role1: { uid: Uid; name: string; definedOn: Uid } | null;
    role2: { uid: Uid; name: string; definedOn: Uid } | null;
  }> => {
    const { role1Fact, role2Fact } =
      await this.getEffectiveRequiredRoleFacts(relationUID);

    return {
      role1: role1Fact
        ? {
            uid: role1Fact.rh_object_uid,
            name: role1Fact.rh_object_name,
            definedOn: role1Fact.lh_object_uid,
          }
        : null,
      role2: role2Fact
        ? {
            uid: role2Fact.rh_object_uid,
            name: role2Fact.rh_object_name,
            definedOn: role2Fact.lh_object_uid,
          }
        : null,
    };
  };

  /**
   * The shared closest-first walk behind #841's getRequiredRoles — returns the
   * EFFECTIVE required-role FACT ROWS (raw, incl. fact_uid) for role-1 (5944)
   * and role-2 (5945), resolved INDEPENDENTLY up the 1146 hierarchy (closest
   * ancestor that declares each wins; either may sit on a different ancestor or
   * on the relation itself).
   *
   * Extracted so two consumers can map it to their own shape without either
   * touching the other's contract (#871):
   *   - getRequiredRoles (#841) → { uid, name, definedOn } (clarity2 relation panel)
   *   - the `getRequiredRoles` NATIVE envelope method → fact-uid graph currency
   *     (the fact carries role kind = rh, defining ancestor = lh, slot = rel).
   * The row's lh_object_uid IS the ancestor that declared the role (the query
   * filters on it), so definedOn == role*Fact.lh_object_uid.
   */
  getEffectiveRequiredRoleFacts = async (
    relationUID: Uid,
  ): Promise<{ role1Fact: any | null; role2Fact: any | null }> => {
    const specH = await this._getSpecializationHierarchyInternal(relationUID);

    const query = `
      SELECT * FROM facts
      WHERE lh_object_uid = $1
      AND rel_type_uid = $2
    `;

    let role1Fact: any | null = null;
    let role2Fact: any | null = null;

    for (const fact of specH.facts) {
      if (role1Fact && role2Fact) break;
      const ancestorUid = fact.lh_object_uid;

      if (!role1Fact) {
        const r1 = await this.graphService.execQuery<Fact>(query, [
          ancestorUid,
          REQUIRES_ROLE_1,
        ]);
        if (r1.length > 0) role1Fact = r1[0];
      }

      if (!role2Fact) {
        const r2 = await this.graphService.execQuery<Fact>(query, [
          ancestorUid,
          REQUIRES_ROLE_2,
        ]);
        if (r2.length > 0) role2Fact = r2[0];
      }
    }

    return { role1Fact, role2Fact };
  };

  /**
   * The kinds that can play a role, nearest grant first (#1246): walk the
   * role's cached lineage (the role itself, then its supertypes, nearest
   * first) and stop at the first level with any grant; a nearer grant hides
   * the levels above it.
   *
   * A grant is a fact of 5343 or one of its subtypes (#16, Gellish 2020;
   * 2012's 4714 means something else there). Role 1 is the player, role 2
   * the role, and which end is which is read from the fact's phrase, never
   * its position: the library stores every grant role first with an inverse
   * phrase (`guarded > 5343 "is by definition a role of a" > anything`), and
   * since the role's lineage reaches 730000 its right end is inside the
   * levels too. Relica writes grants player first with the base phrase; a
   * phrase the relation doesn't record reads as stored.
   *
   * Returns that level's grants by fact UID, each as a row with the player
   * on the LH and the granting level on the RH, whichever way it is stored
   * (the fact's own `fact_uid`, relation and collection). Scoped: only grants
   * in the caller's collections (and global ones); the chain itself is the
   * full lineage either way, so validation and the details panel walk the
   * same levels. An empty scope reads nothing.
   */
  getPossibleRolePlayers = async (roleUID: Uid, visibleCollections: Uid[]) => {
    if (!visibleCollections || visibleCollections.length === 0) return [];
    return this._getPossibleRolePlayersImpl(roleUID, visibleCollections);
  };

  /** Unscoped: internal callers only (validation's `canPlayRoleP`). */
  _getPossibleRolePlayersInternal = async (roleUID: Uid) => {
    return this._getPossibleRolePlayersImpl(roleUID, null);
  };

  /** 5343 and its subtypes, from the taxonomy cache. */
  private grantRelations = async (): Promise<Uid[]> => [
    ROLE_GRANT,
    ...(await this.cacheService.allDescendantsOf(ROLE_GRANT)),
  ];

  /**
   * `facts` with the player on the LH and the role on the RH, each fact's
   * sides read from its phrase (see getPossibleRolePlayers).
   */
  private playerFirst = async (facts: Fact[]): Promise<Fact[]> => {
    if (facts.length === 0) return [];
    const relations = [...new Set(facts.map((f) => f.rel_type_uid))];
    const wordings = await new FactNames(
      this.graphService,
      this,
      this.cacheService,
    ).relationWordings(
      relations.map((rel_type_uid) => ({ rel_type_uid })),
      null,
    );
    const readings: Readings = new Map(
      [...wordings].map(([uid, wording]) => [uid, wording.readings]),
    );
    return facts.map((fact) =>
      roleOneOnLeft(fact, readings)
        ? fact
        : {
            ...fact,
            lh_object_uid: fact.rh_object_uid,
            lh_object_name: fact.rh_object_name,
            rh_object_uid: fact.lh_object_uid,
            rh_object_name: fact.lh_object_name,
          },
    );
  };

  private _getPossibleRolePlayersImpl = async (
    roleUID: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const lineage = await this.cacheService.lineageOf(roleUID);
    const levels = lineage.length > 0 ? lineage : [roleUID];
    const stored = await this.graphService.execQuery<Fact>(
      `
      SELECT * FROM facts
      WHERE rel_type_uid = ANY($3::text[])
      AND (rh_object_uid = ANY($1::text[]) OR lh_object_uid = ANY($1::text[]))
      AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
    `,
      [levels, visibleCollections, await this.grantRelations()],
    );
    const grants = await this.playerFirst(stored);
    for (const level of levels) {
      const atLevel = grants.filter((fact) => fact.rh_object_uid === level);
      if (atLevel.length > 0) {
        return atLevel.sort((a, b) => compareUids(a.fact_uid, b.fact_uid));
      }
    }
    return [];
  };

  /**
   * The relations that require this role or one of its supertypes, nearest
   * level first: the `relation > 5944|5945 > level` rows (#16). Stops at
   * the first level with any.
   */
  getRequiringRelations = async (roleUID: Uid) => {
    const lineage = await this.cacheService.lineageOf(roleUID);
    for (const level of lineage.length > 0 ? lineage : [roleUID]) {
      const result = await this.graphService.execQuery<Fact>(
        `
        SELECT * FROM facts
        WHERE rh_object_uid = $1
        AND rel_type_uid IN ($2, $3)
        ORDER BY ${byFactUid()}
      `,
        [level, REQUIRES_ROLE_1, REQUIRES_ROLE_2],
      );
      if (result.length > 0) return result;
    }
    return [];
  };

  getFact = async (factUID: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return null;
    return this._getFactImpl(factUID, visibleCollections);
  };

  _getFactInternal = async (factUID: Uid) => {
    return this._getFactImpl(factUID, null);
  };

  private _getFactImpl = async (
    factUID: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const query = `
      SELECT * FROM facts
      WHERE fact_uid = $1
        AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
    `;
    const result = await this.graphService.execQuery<StoredFactRow>(query, [
      factUID,
      visibleCollections,
    ]);

    if (result.length === 0) {
      return null;
    }

    return result[0];
  };

  getFacts = async (factUIDs: Uid[], visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return null;
    const query = `
      SELECT * FROM facts
      WHERE fact_uid = ANY($1::text[])
        AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
    `;
    const result = await this.graphService.execQuery<Fact>(query, [
      factUIDs,
      visibleCollections,
    ]);

    if (result.length === 0) {
      return null;
    }

    return result;
  };

  getDefinitiveFacts = async (uid: Uid, visibleCollections: Uid[]) => {
    if (visibleCollections.length === 0) return [];
    return this._getDefinitiveFactsImpl(uid, visibleCollections);
  };

  _getDefinitiveFactsInternal = async (uid: Uid) => {
    return this._getDefinitiveFactsImpl(uid, null);
  };

  private _getDefinitiveFactsImpl = async (
    uid: Uid,
    visibleCollections: Uid[] | null,
  ) => {
    const specializationFact = await this._getSpecializationFactImpl(
      uid,
      visibleCollections,
    );
    const classificationFact = await this._getClassificationFactImpl(
      uid,
      visibleCollections,
    );
    const qualificationFact = await this._getQualificationFactImpl(
      uid,
      visibleCollections,
    );

    if (
      specializationFact.length === 0 &&
      classificationFact.length === 0 &&
      qualificationFact.length === 0
    ) {
      return [];
    }

    if (specializationFact.length > 0) {
      return specializationFact;
    }

    if (classificationFact.length > 0) {
      return classificationFact;
    }

    if (qualificationFact.length > 0) {
      return qualificationFact;
    }

    return [];
  };

  getDefinitiveFactsBatch = async (
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<{ uid: Uid; facts: any[] }[]> => {
    this.logger.debug(`Getting definitive facts batch for ${uids.length} UIDs`);

    if (uids.length === 0 || visibleCollections.length === 0) {
      return uids.map((uid) => ({ uid, facts: [] }));
    }

    try {
      const query = `
        SELECT
          fact_uid,
          lh_object_uid,
          lh_object_name,
          rel_type_uid,
          rel_type_name,
          rh_object_uid,
          rh_object_name,
          partial_definition,
          full_definition,
          collection_uid,
          collection_name,
          language_uid,
          language,
          approval_status,
          author,
          reference
        FROM facts
        WHERE lh_object_uid = ANY($1::text[])
          AND rel_type_uid IN ('1146', '1225', '1726')
          AND ($2::text[] IS NULL OR collection_uid = ANY($2::text[]) OR collection_uid IS NULL)
        ORDER BY ${byUid("lh_object_uid")}, rel_type_uid, ${byFactUid()}
      `;

      const result = await this.graphService.execQuery<DefinitiveFactRow>(
        query,
        [uids, visibleCollections],
      );

      // Group facts by UID and apply priority logic
      const factsByUid = new Map<Uid, any[]>();

      result.forEach((row) => {
        const uid = row.lh_object_uid;

        if (!factsByUid.has(uid)) {
          factsByUid.set(uid, []);
        }

        // Only the fact columns callers read
        const cleanFact = {
          fact_uid: row.fact_uid,
          lh_object_uid: row.lh_object_uid,
          lh_object_name: row.lh_object_name,
          rel_type_uid: row.rel_type_uid,
          rel_type_name: row.rel_type_name,
          rh_object_uid: row.rh_object_uid,
          rh_object_name: row.rh_object_name,
          partial_definition: row.partial_definition,
          full_definition: row.full_definition,
          collection_uid: row.collection_uid,
          collection_name: row.collection_name,
        };

        // Add optional fields only if they exist
        if (row.language_uid) cleanFact["language_uid"] = row.language_uid;
        if (row.language) cleanFact["language"] = row.language;
        if (row.approval_status)
          cleanFact["approval_status"] = row.approval_status;
        if (row.author) cleanFact["author"] = row.author;
        if (row.reference) cleanFact["reference"] = row.reference;

        factsByUid.get(uid)!.push(cleanFact);
      });

      // Apply priority logic: specialization (1146) > classification (1225) > qualification (1726)
      return uids.map((uid) => {
        const facts = factsByUid.get(uid) || [];

        if (facts.length === 0) {
          return { uid, facts: [] };
        }

        // Find facts by priority
        const specializationFacts = facts.filter(
          (f) => f.rel_type_uid === "1146",
        );
        if (specializationFacts.length > 0) {
          return { uid, facts: specializationFacts };
        }

        const classificationFacts = facts.filter(
          (f) => f.rel_type_uid === "1225",
        );
        if (classificationFacts.length > 0) {
          return { uid, facts: classificationFacts };
        }

        const qualificationFacts = facts.filter(
          (f) => f.rel_type_uid === "1726",
        );
        if (qualificationFacts.length > 0) {
          return { uid, facts: qualificationFacts };
        }

        return { uid, facts: [] };
      });
    } catch (error) {
      this.logger.error(
        `Error getting definitive facts batch for UIDs: ${uids}`,
        error,
      );
      throw error;
    }
  };
}
