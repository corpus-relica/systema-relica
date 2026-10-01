import { Injectable, Logger } from '@nestjs/common';
import { GraphServicePg } from '../graph/graph.service.pg';
import { CacheService } from '../cache/cache.service';
import {
  textSearchQuery,
  countTextSearchQuery,
  uidSearchQuery,
  countUIDSearchQuery,
  individualsOfKindsQuery,
  countIndividualsOfKindsQuery,
} from '../graph/queries.pg';
import { SearchFilter, SearchFilterSchema } from '@relica/websocket-contracts';

const ANYTHING_UID = 730000;

/** A search filter from the wire, or an error naming what's wrong. */
export function parseSearchFilter(filter: unknown): SearchFilter {
  const parsed = SearchFilterSchema.safeParse(filter);
  if (!parsed.success) {
    throw new Error(
      'Invalid search filter: expected { type: "constraint" | "individuals-of", uid: positive integer, exclude?: positive integers, withoutValues?: boolean }',
    );
  }
  return parsed.data;
}

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
  ) {}

  /**
   * General text search across all entity types. A filter restricts it to a
   * kind (#1104): `constraint` lists the kind itself and its subtypes;
   * `individuals-of` lists the individuals classified under the kind or any
   * of its subtypes. Its `exclude` leaves out other kinds with their
   * subtypes (#1122), and `withoutValues` leaves out a `constraint` list's
   * values, the entries that come from a 1726 fact (#1123).
   */
  async searchGeneral(
    searchTerm: string,
    collectionUID: number,
    page = 1,
    pageSize = 10,
    filter: unknown = null,
    exactMatch = false,
    visibleCollections?: number[],
  ) {
    let cone: number[] = [];
    let relTypes = [1146, 1726, 1981, 1225]; // All entity types
    if (filter != null) {
      const { type, uid, exclude, withoutValues } = parseSearchFilter(filter);
      if (type === 'individuals-of') {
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
      if (withoutValues) relTypes = relTypes.filter((rel) => rel !== 1726);
    }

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
    searchTerm: number,
    collectionUID: number,
    page = 1,
    pageSize = 10,
    filter = null,
    visibleCollections?: number[],
  ) {
    let descendants = [];
    if (filter) {
      descendants = await this.cacheService.allDescendantsOf(
        parseInt(filter.uid),
      );
    }

    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      searchTerm,
      [1146, 1726, 1981, 1225], // All entity types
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
    collectionUID: number,
    page = 1,
    pageSize = 10,
    visibleCollections?: number[],
  ) {
    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      searchTerm,
      [1225], // Individuals only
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
    searchTerm: number,
    collectionUID: number,
    page = 1,
    pageSize = 10,
    visibleCollections?: number[],
  ) {
    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      searchTerm,
      [1225], // Individuals only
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
    collectionUID: number,
    page = 1,
    pageSize = 10,
    visibleCollections?: number[],
  ) {
    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      searchTerm,
      [1146, 1981], // Kinds only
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
    searchTerm: number,
    collectionUID: number,
    page = 1,
    pageSize = 50,
    visibleCollections?: number[],
  ) {
    return this.executeSearch(
      uidSearchQuery,
      countUIDSearchQuery,
      searchTerm,
      [1146, 1981], // Kinds only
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
    kindUid: number,
    collectionUID: number,
    page = 1,
    pageSize = 10,
    visibleCollections?: number[],
    exclude: number[] = [],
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
      searchTerm ?? '',
      collectionUID ? String(collectionUID) : '',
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
   * The kind itself and every subtype (the Redis cone excludes the root),
   * without each excluded kind and its subtypes (#1122).
   */
  private async kindCone(
    kindUid: number,
    exclude: number[] = [],
  ): Promise<number[]> {
    const cone = await this.coneOf(kindUid);
    if (!exclude.length) return cone;
    const left = new Set(
      (await Promise.all(exclude.map((uid) => this.coneOf(uid)))).flat(),
    );
    return cone.filter((uid) => !left.has(uid));
  }

  private async coneOf(kindUid: number): Promise<number[]> {
    const descendants = await this.cacheService.allDescendantsOf(kindUid);
    return [kindUid, ...descendants.filter((uid) => uid !== kindUid)];
  }

  /**
   * Core search execution logic (previously in ExecuteSearchQueryService)
   */
  private async executeSearch(
    searchQuery: string,
    countQuery: string,
    searchTerm: string | number,
    relTypeUIDs: number[] = [],
    filterUIDs: number[] = [],
    collectionUID: number,
    page = 1,
    pageSize = 10,
    exactMatch = false,
    visibleCollections?: number[],
  ) {
    const skip = (page - 1) * pageSize;

    // Execute the search query
    const result = await this.graphService.execQuery(searchQuery, {
      searchTerm,
      relTypeUIDs,
      filterUIDs,
      collectionUID: collectionUID || '',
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
      collectionUID: collectionUID || '',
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
