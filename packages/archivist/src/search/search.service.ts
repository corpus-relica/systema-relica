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

interface NameMatchRow {
  uid: Uid;
  name: string | null;
  matched_name: string | null;
  via: Uid;
  score: number;
}

interface VectorMatchRow {
  uid: Uid;
  name: string | null;
  via: Uid;
  similarity: number;
}

interface DefinitionRow {
  uid: Uid;
  definition: string | null;
  parents: unknown;
}

const ANYTHING_UID = "730000";

const NAMING_FAMILIES: Uid[] = ["1146", "1225", "1980"];
const QUALIFICATION_UID = "1726";

const SHORT_TERM = 3;

export const TRIGRAM_THRESHOLD = "0.5";

export const HYBRID_DEFAULT_LIMIT = 20;
export const HYBRID_MAX_LIMIT = 100;

export const VECTOR_MIN_SIMILARITY = 0.35;

export const VECTOR_CANDIDATES = 100;

const NUMERIC_TERM = /^(?=.*\d)[\d\s.,+\-%]+$/;

export interface HybridSearchInput {
  query: string;
  filter?: unknown;
  valuesOf?: Uid;
  collectionUID?: Uid;
  limit?: number;
  vectors?: boolean;
}

export interface HybridMatch {
  uid: Uid;
  name: string;
  matchedName: string;
  matchedVia: Uid;
  score: number;
  sources: { trgm?: number; vector?: number };
}

export interface HybridParent {
  uid: Uid;
  name: string;
  via: Uid;
}

export interface HybridHit extends HybridMatch {
  nature: EntityMetadata["nature"];
  category: EntityMetadata["category"];
  definition: string;
  parents: HybridParent[];
}

/** Answers a thing's parents from its defining facts, each parent and relation once. */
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

/** Answers a search filter from the wire, or throws saying what one looks like. */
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

  private vectorErrorLogged = false;

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly gellishBaseService: GellishBaseService,
    @Optional() private readonly queryEmbedder?: QueryEmbedder,
  ) {}

  /**
   * Finds things by any name they have: their own, a synonym, an abbreviation, a
   * code, a symbol or a reading. A filter restricts it to a kind: `constraint`
   * lists the kind and its subtypes, `individuals-of` the individuals classified
   * under them. Its `exclude` leaves out other kinds with their subtypes, and
   * `withoutValues` leaves out a `constraint` list's values.
   * `collectionUID` narrows it to names stored in that collection.
   */
  async searchGeneral(
    searchTerm: string,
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
      cone = await this.kindCone(uid, exclude);
      if (!cone.length) return { facts: [], totalCount: 0 };
      withoutValues = !!parsed.withoutValues;
    }
    const relTypes = await this.namingRelTypes(withoutValues);

    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      [relTypes, exactMatch, searchTerm, collectionUID || "", cone],
      page,
      pageSize,
      visibleCollections,
    );
  }

  /** Finds the names and defining facts of the thing with this UID. */
  async searchGeneralByUID(
    searchTerm: Uid,
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      [["1146", "1726", "1981", "1225"], searchTerm, collectionUID || ""],
      page,
      pageSize,
      visibleCollections,
    );
  }

  /** Finds individuals by name. */
  async searchIndividuals(
    searchTerm: string,
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      [["1225"], false, searchTerm, collectionUID || "", []],
      page,
      pageSize,
      visibleCollections,
    );
  }

  /** Finds the individual with this UID. */
  async searchIndividualsByUID(
    searchTerm: Uid,
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      [["1225"], searchTerm, collectionUID || ""],
      page,
      pageSize,
      visibleCollections,
    );
  }

  /** Finds kinds by their own name or a synonym. */
  async searchKinds(
    searchTerm: string,
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 10,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      [["1146", "1981"], false, searchTerm, collectionUID || "", []],
      page,
      pageSize,
      visibleCollections,
    );
  }

  /** Finds the kind with this UID. */
  async searchKindsByUID(
    searchTerm: Uid,
    collectionUID: Uid | undefined,
    page = 1,
    pageSize = 50,
    visibleCollections?: Uid[],
  ) {
    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      [["1146", "1981"], searchTerm, collectionUID || ""],
      page,
      pageSize,
      visibleCollections,
    );
  }

  /**
   * Lists the individuals classified under a kind or any of its subtypes, one
   * classification fact each; an empty term lists them all, and 730000 "anything"
   * means every individual. Lists nothing without a scope.
   */
  async searchIndividualsOfKind(
    searchTerm: string,
    kindUid: Uid,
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
   * Finds things by name and by meaning, one hit each, best first, in the
   * caller's collections; without any it finds nothing. Values are left out unless
   * `valuesOf` asks for a kind's, numbers match by exact name only, and dates,
   * points and periods never match. `collectionUID` narrows which names match, and
   * one the caller can't see is refused. `retrieval` says whether meaning took part.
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
      this.coneOf(INFORMATION_UID),
    ]);
    const valueKinds =
      input.valuesOf != null ? await this.coneOf(input.valuesOf) : null;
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
    if (wantVectors && strong < limit) {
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
   * Answers the things nearest a term's vector, most similar first, or null when
   * meaning search can't answer.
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

  /** Adds what each found thing is, its definition and its parents. */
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

  /** Answers these kinds with their subtypes, in one list. */
  private conesOf(uids: Uid[]): Promise<Uid[]> {
    return conesOf(this.cacheService, uids);
  }

  /**
   * Answers the relation types a name search reads, without the qualifications
   * when values are left out.
   */
  private async namingRelTypes(withoutValues: boolean): Promise<Uid[]> {
    const relTypes = (
      await Promise.all(NAMING_FAMILIES.map((uid) => this.coneOf(uid)))
    ).flat();
    if (!withoutValues) return [...new Set(relTypes)];
    const values = new Set(await this.coneOf(QUALIFICATION_UID));
    return [...new Set(relTypes)].filter((uid) => !values.has(uid));
  }

  /** Answers a kind with its subtypes, without each excluded kind and its subtypes. */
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
   * Answers one page of a plain search and how many rows there are in all.
   * `filters` are the parameters the search and its count share; an empty or
   * missing scope reads every collection.
   */
  private async executeSearch(
    searchQuery: string,
    countQuery: string,
    filters: unknown[],
    page: number,
    pageSize: number,
    visibleCollections?: Uid[],
  ) {
    const visible = visibleCollections?.length ? visibleCollections : null;
    const rows = await this.graphService.execQuery(searchQuery, [
      ...filters,
      (page - 1) * pageSize,
      pageSize,
      visible,
    ]);
    const [count] = await this.graphService.execQuery(countQuery, [
      ...filters,
      visible,
    ]);
    return {
      facts: rows.map((row) => this.graphService.transformResult(row)),
      totalCount: count?.total ?? 0,
    };
  }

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
