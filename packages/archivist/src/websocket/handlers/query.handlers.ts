import { Injectable } from '@nestjs/common';
import { Socket } from 'socket.io';
import { QueryService } from '../../query/query.service';
import { QueryMessage } from '../types/websocket.types';
import { GELParserResult } from '@relica/types';
import { GellishParser } from '../../query/GellishParser2';

@Injectable()
export class QueryHandlers {
  private readonly parser = new GellishParser();

  constructor(private readonly queryService: QueryService) {}

  private buildScopedFilterOptions(data: QueryMessage) {
    if (Array.isArray(data.visibleCollections)) {
      return {
        ...data.filterOptions,
        collections: data.visibleCollections,
      };
    }

    return data.filterOptions;
  }

  async handleQueryExecute(data: QueryMessage, client: Socket) {
    try {
      const filterOptions = this.buildScopedFilterOptions(data);

      // Default-deny: explicit empty visibleCollections should never execute unscoped.
      if (
        Array.isArray(data.visibleCollections) &&
        data.visibleCollections.length === 0
      ) {
        return {
          facts: [],
          groundingFacts: [],
          vars: [],
          totalCount: 0,
        };
      }

      // If query is empty, bypass parsing and use filters only
      if (!data.query || data.query.trim() === '') {
        // Direct execution with filters only - no GEL parsing needed
        return await this.queryService.executeWithFiltersOnly(
          filterOptions,
          data.page || 1,
          data.pageSize || 20,
        );
      }

      // Parse the query string using GellishParser2
      const parserResult: GELParserResult = this.parser.parse(data.query);
      return await this.queryService.interpretQuery(
        parserResult,
        data.page || 1,
        data.pageSize || 20,
        filterOptions,
      );
    } catch (error) {
      // Return parsing errors with helpful context
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      throw new Error(`GEL Query parsing failed: ${errorMessage}`);
    }
  }

  async handleQueryValidate(data: QueryMessage, client: Socket) {
    try {
      // Validate input
      const query = data.query;
      if (typeof query !== 'string') {
        throw new Error(`Query must be a string, got ${typeof query}`);
      }
      if (query.trim() === '') {
        throw new Error('Query cannot be empty');
      }

      // Create a fresh parser instance to avoid state issues
      const validationParser = new GellishParser();
      validationParser.parse(query);
      return {
        valid: true,
        message: 'Query syntax is valid',
        query: query,
      };
    } catch (error) {
      // Return detailed parsing error information with safer error handling
      let errorMessage = 'Unknown parsing error';
      let line = 1;
      let column = 1;

      try {
        errorMessage = error instanceof Error ? error.message : String(error);

        // Extract line/column information from Ohm parsing error if available
        const lineMatch = errorMessage.match(/Line (\d+), col (\d+)/);
        if (lineMatch && lineMatch.length >= 3) {
          line = parseInt(lineMatch[1], 10) || 1;
          column = parseInt(lineMatch[2], 10) || 1;
        }
      } catch (innerError) {
        errorMessage = 'Error processing validation result';
      }

      return {
        valid: false,
        error: errorMessage,
        line,
        column,
        query: data.query,
      };
    }
  }

  async handleQueryParse(data: QueryMessage, client: Socket) {
    // parseQuery method doesn't exist - returning empty result
    return { parsed: null, message: 'Query parsing not implemented' };
  }
}
