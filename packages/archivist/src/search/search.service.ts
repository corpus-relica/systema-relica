import { Injectable, Logger } from '@nestjs/common';
import { GraphServicePg } from '../graph/graph.service.pg';
import { CacheService } from '../cache/cache.service';
import {
  textSearchQuery,
  countTextSearchQuery,
  uidSearchQuery,
  countUIDSearchQuery,
} from '../graph/queries.pg';

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
  ) {}

  /**
   * General text search across all entity types
   */
  async searchGeneral(
    searchTerm: string,
    collectionUID: number,
    page = 1,
    pageSize = 10,
    filter = null,
    exactMatch = false,
    visibleCollections?: number[],
  ) {
    let descendants = [];
    if (filter) {
      descendants = await this.cacheService.allDescendantsOf(
        parseInt(filter.uid),
      );
    }

    return this.executeSearch(
      textSearchQuery,
      countTextSearchQuery,
      searchTerm,
      [1146, 1726, 1981, 1225], // All entity types
      descendants,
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
