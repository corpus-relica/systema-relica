import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { SearchFilter } from "@relica/websocket-contracts";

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

  async searchUid(uid: string, visibleCollections: number[]) {
    try {
      return await this.archivistClient.searchUid(uid, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed to search for UID '${uid}':`, error);
      throw error;
    }
  }
}
