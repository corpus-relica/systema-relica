import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import {
  HybridSearchInput,
  ResolveInput,
  SuggestSupertypeInput,
  SearchFilter,
} from "@relica/websocket-contracts";
import type { Uid } from "@relica/types";

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async searchText(
    searchTerm: string,
    visibleCollections: Uid[],
    collectionUID?: Uid,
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
  async searchHybrid(input: HybridSearchInput, visibleCollections: Uid[]) {
    try {
      return await this.archivistClient.searchHybrid(input, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed hybrid search for '${input.query}':`, error);
      throw error;
    }
  }

  /** search:resolve (#1309), in the caller's collections. */
  async resolve(input: ResolveInput, visibleCollections: Uid[]) {
    try {
      return await this.archivistClient.resolve(input, visibleCollections);
    } catch (error) {
      this.logger.error(
        `Failed to resolve ${input.mentions.length} mention(s):`,
        error,
      );
      throw error;
    }
  }

  /** search:suggest-supertype (#1427), in the caller's collections. */
  async suggestSupertype(
    input: SuggestSupertypeInput,
    visibleCollections: Uid[],
  ) {
    try {
      return await this.archivistClient.suggestSupertype(
        input,
        visibleCollections,
      );
    } catch (error) {
      this.logger.error(
        `Failed to suggest supertypes for ${input.concepts.length} concept(s):`,
        error,
      );
      throw error;
    }
  }

  async searchUid(uid: string, visibleCollections: Uid[]) {
    try {
      return await this.archivistClient.searchUid(uid, visibleCollections);
    } catch (error) {
      this.logger.error(`Failed to search for UID '${uid}':`, error);
      throw error;
    }
  }
}
