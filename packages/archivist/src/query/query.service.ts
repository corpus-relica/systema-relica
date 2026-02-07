import { Injectable, Logger } from '@nestjs/common';
import { GraphServicePg } from '../graph/graph.service.pg';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { Fact, GELParserResult } from '@relica/types';
import { GellishToSQLConverter } from './GellishToSQLConverter';
import { QueryResultProcessor } from './query-result-processor.service';
import { flattenToFacts } from './gel-parser-result-handler';
import { GellishParser } from './GellishParser2';

// Filter options for export queries
export interface ExportFilterOptions {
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
    field: 'lh_object_name' | 'rh_object_name' | 'rel_type_name';
    term: string;
    mode?: 'contains' | 'prefix' | 'fuzzy';
  };
}

@Injectable()
export class QueryService {
  private readonly logger = new Logger(QueryService.name);

  constructor(
    private readonly graphServicePg: GraphServicePg,
    private readonly gellishBaseService: GellishBaseService,
    private readonly gellishToSQLConverter: GellishToSQLConverter,
    private readonly queryResultProcessor: QueryResultProcessor,
  ) {
    this.logger.log('Query engine: PostgreSQL');
  }

  /**
   * Convert named parameters ($pageSize, $offset) to positional parameters ($1, $2)
   * PostgreSQL pg library requires positional parameters
   */
  private convertNamedToPositionalParams(
    query: string,
    params: any,
  ): { query: string; values: any[] } {
    const values: any[] = [];

    // Find all named parameters in the query (e.g., $pageSize, $offset, $collections)
    const paramRegex = /\$([a-zA-Z_][a-zA-Z0-9_]*)/g;
    let match;
    const uniqueParams = new Set<string>();

    while ((match = paramRegex.exec(query)) !== null) {
      uniqueParams.add(match[1]);
    }

    // Build ordered parameter list
    let index = 1;
    const paramMap = new Map<string, number>();

    for (const paramName of uniqueParams) {
      if (params[paramName] !== undefined) {
        paramMap.set(paramName, index);
        values.push(params[paramName]);
        index++;
      }
    }

    // Replace named params with positional params
    let convertedQuery = query;
    for (const [paramName, paramIndex] of paramMap) {
      const regex = new RegExp(`\\$${paramName}\\b`, 'g');
      convertedQuery = convertedQuery.replace(regex, `$${paramIndex}`);
    }

    return { query: convertedQuery, values };
  }

  async validate(gelQuery: string): Promise<{
    isValid: boolean;
    errors?: string[];
  }> {
    try {
      // Basic validation for empty query
      if (!gelQuery || !gelQuery.trim()) {
        return { isValid: false, errors: ['Query cannot be empty'] };
      }

      // Parse to validate syntax
      const parser = new GellishParser();
      parser.parse(gelQuery.trim());

      return { isValid: true };
    } catch (error) {
      this.logger.error('Error validating GEL query', error);
      return { isValid: false, errors: [error] };
    }
  }

  async execute(
    gelQuery: string,
    filterOptions?: ExportFilterOptions,
  ): Promise<{
    facts: Fact[];
    groundingFacts: Fact[];
    vars: any[];
    totalCount: number;
  }> {
    try {
      // Parse the GEL query
      const parser = new GellishParser();
      const parserResult = parser.parse(gelQuery.trim());
      if (!parserResult) {
        throw new Error('Invalid GEL query syntax');
      }

      // Interpret the parsed query with optional filters
      return await this.interpretQuery(parserResult, 1, 100, filterOptions);
    } catch (error) {
      this.logger.error('Error executing GEL query', error);
      throw error;
    }
  }

  async interpretQuery(
    parserResult: GELParserResult,
    page: number,
    pageSize: number,
    filterOptions?: ExportFilterOptions,
  ): Promise<{
    facts: Fact[];
    groundingFacts: Fact[];
    vars: any[];
    totalCount: number;
  }> {
    try {
      // Generate SQL query from parser result
      const { query, params } =
        await this.gellishToSQLConverter.processParserResult(
          parserResult,
          page,
          pageSize,
          filterOptions,
        );

      // Convert named params to positional for pg library
      const { query: pgQuery, values } = this.convertNamedToPositionalParams(
        query,
        params,
      );

      this.logger.debug('Executing PostgreSQL query:', pgQuery);
      this.logger.debug('Query values:', values);

      // Execute via PostgreSQL service
      const result = await this.graphServicePg.execQuery(pgQuery, values);
      const processed = this.queryResultProcessor.processSQLResults(result);
      const facts = processed.facts;
      const variables = processed.variables;

      // Flatten parser result to get original facts for variable resolution
      const flattenedFacts = flattenToFacts(parserResult);
      const resolvedVars = this.queryResultProcessor.resolveVariables(
        variables,
        flattenedFacts,
      );
      const resolvedUIDs: number[] = resolvedVars.reduce((acc, curr) => {
        acc.push(...curr.possibleValues);
        return acc;
      }, []);
      const unanchoredUIDs = resolvedUIDs.filter((uid) => {
        return !facts.some((fact) => {
          return (
            (fact.lh_object_uid === uid && fact.rel_type_uid === 1146) ||
            fact.rel_type_uid === 1225 ||
            fact.rel_type_uid === 1726
          );
        });
      });
      const specFacts: Fact[] =
        await this.gellishBaseService.getSpecializationFacts(unanchoredUIDs);
      const classFacts: Fact[] =
        await this.gellishBaseService.getClassificationFacts(unanchoredUIDs);
      // Get total count
      const totalCount = await this.getTotalCount(parserResult, filterOptions);
      return {
        facts: facts,
        groundingFacts: [...specFacts, ...classFacts],
        vars: resolvedVars,
        totalCount,
      };
    } catch (error) {
      this.logger.error('Error interpreting query', error);
      throw error;
    }
  }

  private async getTotalCount(
    parserResult: GELParserResult,
    filterOptions?: ExportFilterOptions,
  ): Promise<number> {
    const { query, params } =
      await this.gellishToSQLConverter.processParserResult(
        parserResult,
        1,
        1,
        filterOptions,
      );

    // Transform SELECT query into COUNT query
    // Remove LIMIT/OFFSET and wrap in COUNT
    const baseQuery = query
      .replace(/LIMIT\s+\$\w+/gi, '')
      .replace(/OFFSET\s+\$\w+/gi, '')
      .trim();

    // Extract the FROM clause and wrap in count
    const countQuery = `SELECT COUNT(*) as total FROM (${baseQuery}) as subquery`;

    // Remove pagination params from the params object
    const countParams = { ...params };
    delete countParams.pageSize;
    delete countParams.offset;

    const { query: pgQuery, values } = this.convertNamedToPositionalParams(
      countQuery,
      countParams,
    );

    this.logger.debug('Executing PostgreSQL count query:', pgQuery);
    const result = await this.graphServicePg.execQuery(pgQuery, values);
    return Number(result[0]?.total || 0);
  }

  /**
   * Execute a query with filters only (no GEL query)
   * This is used for traditional export filtering without a GEL query
   */
  async executeWithFiltersOnly(
    filterOptions?: ExportFilterOptions,
    page: number = 1,
    pageSize: number = 20,
  ): Promise<{
    facts: Fact[];
    groundingFacts: Fact[];
    vars: any[];
    totalCount: number;
  }> {
    try {
      const { query, params } =
        this.gellishToSQLConverter.buildFilterOnlyQuery(
          filterOptions,
          page,
          pageSize,
        );

      const { query: pgQuery, values } = this.convertNamedToPositionalParams(
        query,
        params,
      );

      this.logger.debug('Executing PostgreSQL filter-only query:', pgQuery);
      const result = await this.graphServicePg.execQuery(pgQuery, values);
      const { facts } = this.queryResultProcessor.processSQLResults(result);

      // Get total count for filtered results using subquery approach
      const countParams = { ...params };
      delete countParams.pageSize;
      delete countParams.offset;

      // Remove LIMIT/OFFSET from query and wrap in COUNT
      const baseQuery = query
        .replace(/LIMIT\s+\$\w+/gi, '')
        .replace(/OFFSET\s+\$\w+/gi, '')
        .replace(/ORDER BY\s+[^\s]+\s+(ASC|DESC)?/gi, '')
        .trim();

      const countQuery = `SELECT COUNT(*) as total FROM (${baseQuery}) as subquery`;
      const { query: pgCountQuery, values: countValues } =
        this.convertNamedToPositionalParams(countQuery, countParams);

      const countResult = await this.graphServicePg.execQuery(
        pgCountQuery,
        countValues,
      );
      const totalCount = Number(countResult[0]?.total || 0);

      return {
        facts,
        groundingFacts: [], // No grounding facts for filter-only queries
        vars: [], // No variables for filter-only queries
        totalCount,
      };
    } catch (error) {
      this.logger.error('Error executing filter-only query', error);
      throw error;
    }
  }
}
