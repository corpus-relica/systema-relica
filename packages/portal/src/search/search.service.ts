import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { HybridSearchInput, SearchFilter } from "@relica/websocket-contracts";

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async searchText(
    searchTerm: string,
    visibleCollections: number[],
    collectionUID?: number,
    limit?: number,
    offset?: number,
    filter?: SearchFilter,
  ) {
    try {
      return await this.archivistClient.searchText(
        searchTerm,
        visibleCollections,
        collectionUID,
        limit,
        offset,
        filter,
      );
    } catch (error) {
      this.logger.error(
        `Failed to search text for term '${searchTerm}':`,
        error,
      );
      throw error;
    }
  }

  /** search:hybrid (#959), in the caller's collections. */
  async searchHybrid(input: HybridSearchInput, visibleCollections: number[]) {
    try {
      return await this.archivistClient.searchHybrid(input, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed hybrid search for '${input.query}':`, error);
      throw error;
    }
  }

  async searchUid(uid: string, visibleCollections: number[]) {
    try {
      return await this.archivistClient.searchUid(uid, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed to search for UID '${uid}':`, error);
      throw error;
    }
  }
}
