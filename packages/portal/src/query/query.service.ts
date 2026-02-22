import { Injectable, Logger } from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";

export interface QueryExecuteOptions {
  page?: number;
  pageSize?: number;
  filterOptions?: {
    collections?: number[];
    dateRange?: {
      start?: string;
      end?: string;
    };
    creators?: string[];
    factTypes?: number[];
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

  async executeQuery(query: string, options?: QueryExecuteOptions) {
    try {
      this.logger.debug(`Executing GEL query: ${query.substring(0, 100)}...`);
      return await this.archivistClient.executeQuery(query, options);
    } catch (error) {
      this.logger.error(`Failed to execute GEL query:`, error);
      throw error;
    }
  }

  async validateQuery(query: string) {
    try {
      this.logger.debug(`Validating GEL query: ${query.substring(0, 100)}...`);
      return await this.archivistClient.validateQuery(query);
    } catch (error) {
      this.logger.error(`Failed to validate GEL query:`, error);
      throw error;
    }
  }
}
