import { Injectable, Logger, Optional } from "@nestjs/common";
import { GraphServicePg } from "../graph/graph.service.pg";
import { CacheService } from "../cache/cache.service";
import {
  textSearchQuery,
  countTextSearchQuery,
  uidSearchQuery,
  countUIDSearchQuery,
  individualsOfKindsQuery,
  countIndividualsOfKindsQuery,
  hybridSearchQuery,
  entityDefinitionsQuery,
  vectorSearchQuery,
  VECTOR_SEARCH_SETTINGS,
} from "../graph/queries.pg";
import {
  EntityMetadata,
  SearchFilter,
  SearchFilterSchema,
  HybridSearchRetrieval,
  hybridSearchHiddenCollectionMessage,
} from "@relica/websocket-contracts";
import { MERGE, mergeHybrid, VectorMatch } from "./merge-hybrid";
import { QueryEmbedder } from "./query-embedder.service";
import { GellishBaseService } from "../gellish-base/gellish-base.service";
import { INFORMATION_UID } from "../bootstrapping";
import {
  NAME_FAMILY_UID,
  NUMBER_KINDS,
  TEMPORAL_KINDS,
  coneOf,
  conesOf,
} from "./never-fuzzy";
import { Uid } from "@relica/types";

/** A row of `hybridSearchQuery`: a thing found by one of its names. */
interface NameMatchRow {
  uid: Uid;
  name: string | null;
  matched_name: string | null;
  via: Uid;
  score: number;
}

/** A row of `vectorSearchQuery`: a thing found by meaning. */
interface VectorMatchRow {
  uid: Uid;
  name: string | null;
  via: Uid;
  similarity: number;
}

/** A row of `entityDefinitionsQuery`; `parents` is JSON, read by `parentsFrom`. */
interface DefinitionRow {
  uid: Uid;
  definition: string | null;
  parents: unknown;
}

const ANYTHING_UID = "730000";

/**
 * The rows a name search reads, each with every subtype (#959): kinds (1146,
 * whose cone holds 1726, so values), individuals (1225) and names (1980:
 * synonyms, abbreviations, codes, symbols, readings …).
 */
const NAMING_FAMILIES: Uid[] = ["1146", "1225", "1980"];
const QUALIFICATION_UID = "1726";

/** Terms shorter than this match names that start with them, not by trigram. */
const SHORT_TERM = 3;

/**
 * How close a name must look for `<%` to match (#953). Postgres's default 0.6
 * missed every typo in the eval set that scores 0.50–0.57 against its target
 * (tempreature, voltge, documnet, Berkley, Oaklnd). `<%` reads the setting,
 * so a lower number in the query alone would find nothing more.
 */
export const TRIGRAM_THRESHOLD = "0.5";

export const HYBRID_DEFAULT_LIMIT = 20;
export const HYBRID_MAX_LIMIT = 100;

/**
 * The lowest cosine similarity a meaning match needs (#965, bake-off on eval
 * set 1: related things score 0.45–0.67, meaning targets 0.29–0.63). Absolute,
 * never relative to the best hit, so hidden things can't move it.
 */
export const VECTOR_MIN_SIMILARITY = 0.35;

/**
 * How many meaning matches are fetched: more than the answer's places, so a
 * weak name match the meaning side also found is recognised as one.
 */
export const VECTOR_CANDIDATES = 100;

/** A term that is only a number: meaning search never runs on it. */
const NUMERIC_TERM = /^(?=.*\d)[\d\s.,+\-%]+$/;

/** What `search:hybrid` takes (the contract's HybridSearchInput, #959). */
export interface HybridSearchInput {
  query: string;
  filter?: unknown;
  valuesOf?: Uid;
  collectionUID?: Uid;
  limit?: number;
  vectors?: boolean;
}

/** One thing found, before its nature, category and definition are added. */
export interface HybridMatch {
  uid: Uid;
  name: string;
  matchedName: string;
  matchedVia: Uid;
  score: number;
  sources: { trgm?: number; vector?: number };
}

/** The other side of one of a thing's defining facts (HybridSearchParent). */
export interface HybridParent {
  uid: Uid;
  name: string;
  via: Uid;
}

/** A hit as the contract has it (HybridSearchHit): what the thing is, too. */
export interface HybridHit extends HybridMatch {
  nature: EntityMetadata["nature"];
  category: EntityMetadata["category"];
  definition: string;
  parents: HybridParent[];
}

/**
 * A thing's parents from its defining facts, each once: a parent reached by
 * two facts of the same relation (a duplicate) is listed once (#1208).
 */
function parentsFrom(rows: unknown): HybridParent[] {
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const parents: HybridParent[] = [];
  for (const row of rows) {
    const parent = {
      uid: row?.uid,
      name: row?.name ?? "",
      via: row?.via,
    };
    const key = `${parent.uid}:${parent.via}`;
    if (seen.has(key)) continue;
    seen.add(key);
    parents.push(parent);
  }
  return parents;
}

/** A search filter from the wire, or an error naming what's wrong. */
export function parseSearchFilter(filter: unknown): SearchFilter {
  const parsed = SearchFilterSchema.safeParse(filter);
  if (!parsed.success) {
    throw new Error(
      'Invalid search filter: expected { type: "constraint" | "individuals-of", uid: a UID as text, exclude?: UIDs as text, withoutValues?: boolean }',
    );
  }
  return parsed.data;
}

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  /** Logged once, so a missing table or extension doesn't flood the log. */
  private vectorErrorLogged = false;

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly gellishBaseService: GellishBaseService,
    // Absent (e.g. a test building the service by hand): names only.
    @Optional() private readonly queryEmbedder?: QueryEmbedder,
  ) {}

  /**
   * General text search over every name a thing has: its kind, individual
   * and value rows, and every name fact (synonyms, abbreviations, codes,
   * symbols, readings …), each family with its subtypes (#959). A filter
   * restricts it to a kind (#1104): `constraint` lists the kind itself and
   * its subtypes; `individuals-of` lists the individuals classified under the
   * kind or any of its subtypes. Its `exclude` leaves out other kinds with
   * their subtypes (#1122), and `withoutValues` leaves out a `constraint`
   * list's values, the entries that come from a 1726 fact or one of its
   * subtypes (#1123).
   */
  async searchGeneral(
    searchTerm: string,
    /** Only names stored in this collection; none: every visible one. */
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    filter: unknown = null,
    exactMatch = false,
    visibleCollections?: Uid[],
  ) {
    let cone: Uid[] = [];
    let withoutValues = false;
    if (filter != null) {
      const parsed = parseSearchFilter(filter);
      const { type, uid, exclude } = parsed;
      if (type === "individuals-of") {
        return this.searchIndividualsOfKind(
          searchTerm,
          uid,
          collectionUID,
          page,
          pageSize,
          visibleCollections,
          exclude,
        );
      }
      // A kind without subtypes restricts to itself instead of lifting the
      // constraint, and a cone left empty by `exclude` lists nothing.
      cone = await this.kindCone(uid, exclude);
      if (!cone.length) return { facts: [], totalCount: 0 };
      withoutValues = !!parsed.withoutValues;
    }
    const relTypes = await this.namingRelTypes(withoutValues);

    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      searchTerm,
      relTypes,
      cone,
      collectionUID,
      page,
      pageSize,
      exactMatch,
      visibleCollections,
    );
  }

  /**
   * General UID search across all entity types
   */
  async searchGeneralByUID(
    searchTerm: Uid,
    /** Only names stored in this collection; none: every visible one. */
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    filter = null,
    visibleCollections?: Uid[],
  ) {
    let descendants: Uid[] = [];
    if (filter) {
      descendants = await this.cacheService.allDescendantsOf(filter.uid);
    }

    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      searchTerm,
      ["1146", "1726", "1981", "1225"], // All entity types
      descendants,
      collectionUID,
      page,
      pageSize,
      false,
      visibleCollections,
    );
  }

  /**
   * Text search for individuals only (relTypeUID 1225)
   */
  async searchIndividuals(
    searchTerm: string,
    /** Only names stored in this collection; none: every visible one. */
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      searchTerm,
      ["1225"], // Individuals only
      [],
      collectionUID,
      page,
      pageSize,
      false,
      visibleCollections,
    );
  }

  /**
   * UID search for individuals only (relTypeUID 1225)
   */
  async searchIndividualsByUID(
    searchTerm: Uid,
    /** Only names stored in this collection; none: every visible one. */
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      searchTerm,
      ["1225"], // Individuals only
      [],
      collectionUID,
      page,
      pageSize,
      false,
      visibleCollections,
    );
  }

  /**
   * Text search for kinds only (relTypeUIDs 1146, 1981)
   */
  async searchKinds(
    searchTerm: string,
    /** Only names stored in this collection; none: every visible one. */
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      searchTerm,
      ["1146", "1981"], // Kinds only
      [],
      collectionUID,
      page,
      pageSize,
      false,
      visibleCollections,
    );
  }

  /**
   * UID search for kinds only (relTypeUIDs 1146, 1981)
   */
  async searchKindsByUID(
    searchTerm: Uid,
    /** Only names stored in this collection; none: every visible one. */
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 50,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      searchTerm,
      ["1146", "1981"], // Kinds only
      [],
      collectionUID,
      page,
      pageSize,
      false,
      visibleCollections,
    );
  }

  /**
   * Individuals classified (1225) under `kindUid` or any of its subtypes
   * (#1104), one row each: their classification fact, so the picked entity
   * is `lh_object_uid`. 730000 "anything" means every individual. Lists
   * nothing without a scope, and an empty term lists them all.
   */
  async searchIndividualsOfKind(
    searchTerm: string,
    kindUid: Uid,
    /** Only names stored in this collection; none: every visible one. */
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    visibleCollections?: Uid[],
    exclude: Uid[] = [],
  ) {
    if (!visibleCollections?.length) {
      return { facts: [], totalCount: 0 };
    }

    const kinds =
      kindUid === ANYTHING_UID && !exclude.length
        ? null
        : await this.kindCone(kindUid, exclude);
    if (kinds && !kinds.length) return { facts: [], totalCount: 0 };
    const filters = [
      kinds,
      searchTerm ?? "",
      collectionUID ?? "",
      visibleCollections,
    ];

    const rows = await this.graphService.execQuery(individualsOfKindsQuery, [
      ...filters,
      (page - 1) * pageSize,
      pageSize,
    ]);
    const countResult = await this.graphService.execQuery(
      countIndividualsOfKindsQuery,
      filters,
    );

    return {
      facts: rows.map((row) => this.graphService.transformResult(row)),
      totalCount: countResult[0]?.total ?? 0,
    };
  }

  /**
   * search:hybrid (#959): things whose names look like the term, one per
   * thing, best first, in the caller's collections (none: nothing, no query).
   * Values are left out unless `valuesOf` asks for one kind's; numbers are
   * matched by exact name only, and dates, points and periods never. With
   * `collectionUID`, only names stored in that collection match (#1217).
   *
   * Meaning matches (#965): the term's vector (QueryEmbedder) is compared with
   * the stored embeddings under the same rules, and `mergeHybrid` puts names
   * first. Skipped for `vectors: false`, short or numeric terms and a number
   * kind's values, and when the strong name matches fill the answer; without
   * a vector (NOUS down or slow, no embeddings) the answer is names only.
   * `retrieval` says which.
   */
  async searchHybrid(
    input: HybridSearchInput,
    visibleCollections?: Uid[],
  ): Promise<{ hits: HybridHit[]; retrieval: HybridSearchRetrieval }> {
    const nothing = {
      hits: [],
      retrieval: { vectors: "skipped" as const },
    };
    const filter =
      input.filter != null ? parseSearchFilter(input.filter) : undefined;
    const query = (input.query ?? "").trim();
    if (!visibleCollections?.length || !query) return nothing;
    // Narrowing never widens: a collection the caller can't see is refused,
    // not searched and not answered as "nothing found" (#1217).
    const { collectionUID } = input;
    if (collectionUID != null && !visibleCollections.includes(collectionUID)) {
      throw new Error(hybridSearchHiddenCollectionMessage(collectionUID));
    }

    let cone: Uid[] | null = null;
    let individualsOnly = false;
    let individualKinds: Uid[] | null = null;
    if (filter?.type === "constraint") {
      cone = await this.kindCone(filter.uid, filter.exclude);
      if (!cone.length) return nothing;
    } else if (filter?.type === "individuals-of") {
      individualsOnly = true;
      if (filter.uid !== ANYTHING_UID || filter.exclude?.length) {
        individualKinds = await this.kindCone(filter.uid, filter.exclude);
        if (!individualKinds.length) return nothing;
      }
    }

    const [
      relTypes,
      nameRelTypes,
      numberKinds,
      temporalKinds,
      informationKinds,
    ] = await Promise.all([
      this.namingRelTypes(false),
      this.coneOf(NAME_FAMILY_UID),
      this.conesOf(NUMBER_KINDS),
      this.conesOf(TEMPORAL_KINDS),
      // Pieces of information are values (#1121), found by default (#1186).
      this.coneOf(INFORMATION_UID),
    ]);
    const valueKinds =
      input.valuesOf != null ? await this.coneOf(input.valuesOf) : null;
    // A number kind's values match by exact name; a kind that only holds
    // number kinds among others (aspect …) still matches fuzzily, and the
    // query leaves its number values out.
    const match =
      input.valuesOf != null && numberKinds.includes(input.valuesOf)
        ? "exact"
        : query.length < SHORT_TERM
          ? "prefix"
          : "fuzzy";
    const limit = Math.min(
      Math.max(1, Math.trunc(input.limit ?? HYBRID_DEFAULT_LIMIT)),
      HYBRID_MAX_LIMIT,
    );

    // Ask for the term's vector now, so NOUS works while the names are found.
    const wantVectors =
      input.vectors !== false && match === "fuzzy" && !NUMERIC_TERM.test(query);
    const vectorOf =
      wantVectors && this.queryEmbedder
        ? this.queryEmbedder.vectorOf(query)
        : null;

    const rows = await this.graphService.execQuery<NameMatchRow>(
      hybridSearchQuery,
      [
        query,
        relTypes,
        nameRelTypes,
        visibleCollections,
        match,
        cone,
        individualsOnly,
        individualKinds,
        valueKinds,
        numberKinds,
        temporalKinds,
        limit,
        collectionUID != null ? [collectionUID] : null,
        informationKinds,
      ],
      { "pg_trgm.word_similarity_threshold": TRIGRAM_THRESHOLD },
    );
    const names: HybridMatch[] = rows.map((row) => ({
      uid: row.uid,
      name: row.name ?? "",
      matchedName: row.matched_name ?? "",
      matchedVia: row.via,
      score: Number(row.score),
      sources: { trgm: Number(row.score) },
    }));

    let retrieval: HybridSearchRetrieval = { vectors: "skipped" };
    let matches = names;
    const strong = names.filter((n) => n.sources.trgm >= MERGE.strong).length;
    if (!wantVectors || strong >= limit) {
      // Meaning matches would only come after these: don't wait for them.
    } else {
      const meanings = vectorOf
        ? await this.meaningMatches(await vectorOf, {
            visibleCollections,
            cone,
            individualsOnly,
            individualKinds,
            valueKinds,
            numberKinds,
            temporalKinds,
            informationKinds,
            collectionUID,
          })
        : null;
      if (meanings) {
        retrieval = { vectors: "used" };
        matches = mergeHybrid(names, meanings, limit);
      } else {
        retrieval = { vectors: "unavailable" };
      }
    }
    return {
      hits: await this.describe(matches, visibleCollections),
      retrieval,
    };
  }

  /**
   * The meaning matches for a term's vector (#965), most similar first; null
   * when there is no vector or the vector search fails (no embeddings table
   * or pgvector, e.g. where migration 008 isn't applied yet): names only.
   */
  private async meaningMatches(
    vector: Awaited<ReturnType<QueryEmbedder["vectorOf"]>>,
    rules: {
      visibleCollections: Uid[];
      cone: Uid[] | null;
      individualsOnly: boolean;
      individualKinds: Uid[] | null;
      valueKinds: Uid[] | null;
      numberKinds: Uid[];
      temporalKinds: Uid[];
      informationKinds: Uid[];
      collectionUID?: Uid;
    },
  ): Promise<VectorMatch[] | null> {
    if (vector.ok === false) return null;
    try {
      const rows = await this.graphService.execQuery<VectorMatchRow>(
        vectorSearchQuery,
        [
          JSON.stringify(vector.vector),
          vector.model,
          VECTOR_CANDIDATES,
          rules.visibleCollections,
          rules.cone,
          rules.individualsOnly,
          rules.individualKinds,
          rules.valueKinds,
          rules.numberKinds,
          rules.temporalKinds,
          rules.collectionUID != null ? [rules.collectionUID] : null,
          VECTOR_MIN_SIMILARITY,
          rules.informationKinds,
        ],
        VECTOR_SEARCH_SETTINGS,
      );
      return rows.map((row) => ({
        uid: row.uid,
        name: row.name ?? "",
        via: row.via,
        similarity: Number(row.similarity),
      }));
    } catch (error) {
      if (!this.vectorErrorLogged) {
        this.vectorErrorLogged = true;
        this.logger.warn(
          `Meaning search failed, answering with names only: ${(error as Error).message}`,
        );
      }
      return null;
    }
  }

  /**
   * What each found thing is (kind or individual, its category), its
   * definition and its parents, in the caller's collections; two batched
   * queries (#959, #1208).
   */
  private async describe(
    matches: HybridMatch[],
    visibleCollections: Uid[],
  ): Promise<HybridHit[]> {
    if (!matches.length) return [];
    const uids = matches.map((match) => match.uid);
    const [{ entities }, definitions] = await Promise.all([
      this.gellishBaseService.getEntitiesMetadata(uids, visibleCollections),
      this.graphService.execQuery<DefinitionRow>(entityDefinitionsQuery, [
        uids,
        visibleCollections,
      ]),
    ]);
    const metadata = new Map(entities.map((entity) => [entity.uid, entity]));
    const definitionOf = new Map<Uid, string>(
      definitions.map((row) => [row.uid, row.definition ?? ""]),
    );
    const parentsOf = new Map<Uid, HybridParent[]>(
      definitions.map((row) => [row.uid, parentsFrom(row.parents)]),
    );
    return matches.map((match) => ({
      ...match,
      nature: metadata.get(match.uid)?.nature ?? "anything",
      category: metadata.get(match.uid)?.category ?? "anything",
      definition: definitionOf.get(match.uid) ?? "",
      parents: parentsOf.get(match.uid) ?? [],
    }));
  }

  /** Each kind with its subtypes, in one list. */
  private conesOf(uids: Uid[]): Promise<Uid[]> {
    return conesOf(this.cacheService, uids);
  }

  /**
   * The relation types a name search reads: the naming families with their
   * subtypes, without the qualifications (1726 and its subtypes) when values
   * are left out.
   */
  private async namingRelTypes(withoutValues: boolean): Promise<Uid[]> {
    const relTypes = (
      await Promise.all(NAMING_FAMILIES.map((uid) => this.coneOf(uid)))
    ).flat();
    if (!withoutValues) return [...new Set(relTypes)];
    const values = new Set(await this.coneOf(QUALIFICATION_UID));
    return [...new Set(relTypes)].filter((uid) => !values.has(uid));
  }

  /**
   * The kind itself and every subtype (the Redis cone excludes the root),
   * without each excluded kind and its subtypes (#1122).
   */
  private async kindCone(kindUid: Uid, exclude: Uid[] = []): Promise<Uid[]> {
    const cone = await this.coneOf(kindUid);
    if (!exclude.length) return cone;
    const left = new Set(
      (await Promise.all(exclude.map((uid) => this.coneOf(uid)))).flat(),
    );
    return cone.filter((uid) => !left.has(uid));
  }

  private coneOf(kindUid: Uid): Promise<Uid[]> {
    return coneOf(this.cacheService, kindUid);
  }

  /**
   * Core search execution logic (previously in ExecuteSearchQueryService)
   */
  private async executeSearch(
    searchQuery: string,
    countQuery: string,
    searchTerm: string,
    relTypeUIDs: Uid[] = [],
    filterUIDs: Uid[] = [],
    /** Only names stored in this collection; none: every visible one. */
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    exactMatch = false,
    visibleCollections?: Uid[],
  ) {
    const skip = (page - 1) * pageSize;

    // Execute the search query
    const result = await this.graphService.execQuery(searchQuery, {
      searchTerm,
      relTypeUIDs,
      filterUIDs,
      collectionUID: collectionUID || "",
      skip: skip,
      pageSize: pageSize,
      exactMatch,
      visibleCollections: visibleCollections?.length
        ? visibleCollections
        : null,
    });

    // Transform results
    const transformedResult = result.map((item) =>
      this.graphService.transformResult(item),
    );

    // Execute count query
    const countResult = await this.graphService.execQuery(countQuery, {
      searchTerm,
      relTypeUIDs,
      filterUIDs,
      collectionUID: collectionUID || "",
      exactMatch,
      visibleCollections: visibleCollections?.length
        ? visibleCollections
        : null,
    });

    // PostgreSQL returns plain objects
    const totalCount = countResult[0]?.total ?? 0;

    return {
      facts: transformedResult,
      totalCount,
    };
  }

  // Legacy method names for backward compatibility
  async getTextSearch(
    ...args: Parameters<typeof SearchService.prototype.searchGeneral>
  ) {
    return this.searchGeneral(...args);
  }

  async getUIDSearch(
    ...args: Parameters<typeof SearchService.prototype.searchGeneralByUID>
  ) {
    return this.searchGeneralByUID(...args);
  }

  async getTextSearchIndividual(
    ...args: Parameters<typeof SearchService.prototype.searchIndividuals>
  ) {
    return this.searchIndividuals(...args);
  }

  async getUIDSearchIndividual(
    ...args: Parameters<typeof SearchService.prototype.searchIndividualsByUID>
  ) {
    return this.searchIndividualsByUID(...args);
  }

  async getTextSearchKind(
    ...args: Parameters<typeof SearchService.prototype.searchKinds>
  ) {
    return this.searchKinds(...args);
  }

  async getUIDSearchKind(
    ...args: Parameters<typeof SearchService.prototype.searchKindsByUID>
  ) {
    return this.searchKindsByUID(...args);
  }
}
