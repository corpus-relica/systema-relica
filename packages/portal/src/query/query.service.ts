import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import type { Uid } from "@relica/types";
import { uidsOf } from "../shared/uids";

export interface QueryExecuteOptions {
  page?: number;
  pageSize?: number;
  filterOptions?: {
    collections?: Uid[];
    dateRange?: {
      start?: string;
      end?: string;
    };
    creators?: string[];
    factTypes?: Uid[];
    maxRecords?: number;
    /** Text search filter for name fields */
    search?: {
      field: "lh_object_name" | "rh_object_name" | "rel_type_name";
      term: string;
      mode?: "contains" | "prefix" | "fuzzy";
    };
  };
}

@Injectable()
export class QueryService {
  private readonly logger = new Logger(QueryService.name);

  constructor(private readonly archivistClient: ArchivistSocketClient) {}

  async executeQuery(
    query: string,
    options?: QueryExecuteOptions,
    visibleCollections?: Uid[],
  ) {
    try {
      this.logger.debug(`Executing GEL query: ${query.substring(0, 100)}...`);
      // The scope is UID text (#32); Number.isFinite dropped all of it.
      const scopedCollections = uidsOf(visibleCollections);
      const scopedOptions: QueryExecuteOptions = {
        ...(options || {}),
        filterOptions: {
          ...(options?.filterOptions || {}),
          collections: scopedCollections,
        },
      };

      return await this.archivistClient.executeQuery(
        query,
        scopedCollections,
        scopedOptions,
      );
    } catch (error) {
      this.logger.error(`Failed to execute GEL query:`, error);
      throw error;
    }
  }

  async validateQuery(query: string, visibleCollections?: Uid[]) {
    try {
      this.logger.debug(`Validating GEL query: ${query.substring(0, 100)}...`);
      // The scope is UID text (#32); Number.isFinite dropped all of it.
      const scopedCollections = uidsOf(visibleCollections);
      return await this.archivistClient.validateQuery(query, scopedCollections);
    } catch (error) {
      this.logger.error(`Failed to validate GEL query:`, error);
      throw error;
    }
  }
}
