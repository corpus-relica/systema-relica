import { Injectable, Logger } from '@nestjs/common';
import { Fact, GELParserResult } from '@relica/types';
import { CacheService } from '../cache/cache.service';
import {
  isFactsResult,
  isOrStatementsResult,
  isOrBlocksResult,
} from './gel-parser-result-handler';
import { ExportFilterOptions } from './query.service';

interface PlaceholderCTE {
  varName: string;
  query: string;
  dependencies: number[];
}

interface PlaceholderPosition {
  placeholderNum: number;
  position: 'lh' | 'rel' | 'rh';
}

@Injectable()
export class GellishToSQLConverter {
  private placeholderCTEs: Map<number, PlaceholderCTE> = new Map();
  // Track placeholder positions for variable resolution in SELECT
  private placeholderPositions: PlaceholderPosition[] = [];
  private readonly logger = new Logger(GellishToSQLConverter.name);

  constructor(private readonly cacheService: CacheService) {}

  /**
   * Main entry point for processing GEL queries into SQL
   * Converts an array of Fact statements into a PostgreSQL query with CTEs
   *
   * @param gellishStatements - Array of GEL fact statements to process
   * @param page - Page number for pagination (1-indexed)
   * @param pageSize - Number of results per page
   * @param filterOptions - Optional export filter options
   * @returns Object containing SQL query string and parameters
   */
  async processGellishQuery(
    gellishStatements: Fact[],
    page: number = 1,
    pageSize: number = 10,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    this.placeholderCTEs.clear();
    this.placeholderPositions = [];
    const params: any = {};
    const allWhereClauses: string[] = [];
    const ctes: string[] = [];

    // Add export filter clauses and parameters
    if (filterOptions) {
      const { filterClauses, filterParams } =
        this.buildFilterClauses(filterOptions);
      allWhereClauses.push(...filterClauses);
      Object.assign(params, filterParams);
    }

    // Process each statement to generate WHERE clauses and CTEs
    for (let i = 0; i < gellishStatements.length; i++) {
      const { whereClause, stmtParams, cteQueries } =
        await this.generateSQLPattern(gellishStatements[i], i);

      if (whereClause) {
        allWhereClauses.push(whereClause);
      }

      if (cteQueries && cteQueries.length > 0) {
        ctes.push(...cteQueries);
      }

      Object.assign(params, stmtParams);
    }

    // Build the CTE part
    const ctePart =
      ctes.length > 0 ? `WITH RECURSIVE\n  ${ctes.join(',\n  ')}\n` : '';

    // Build the WHERE part
    const whereClausePart =
      allWhereClauses.length > 0
        ? `WHERE ${allWhereClauses.join(' AND ')}`
        : '';

    // Build variable columns for placeholder resolution
    const varColumns = this.buildVariableColumns();

    // Task 1.3: Now includes recursive CTEs for type expansion
    // Multiple statements create additional constraints (AND logic)
    const query = `
      ${ctePart}SELECT f.*${varColumns}
      FROM facts f
      ${whereClausePart}
      LIMIT $pageSize
      OFFSET $offset
    `;

    params.pageSize = pageSize;
    params.offset = (page - 1) * pageSize;

    this.logger.debug('Generated SQL Query:\n' + query);
    this.logger.debug('Query Params:', params);

    return { query, params };
  }

  /**
   * Process a parsed GEL result structure
   * Dispatches to appropriate handler based on parser result type
   *
   * @param parserResult - Structured result from GellishParser2
   * @param page - Page number for pagination
   * @param pageSize - Number of results per page
   * @param filterOptions - Optional export filter options
   * @returns Object containing SQL query string and parameters
   */
  async processParserResult(
    parserResult: GELParserResult,
    page: number = 1,
    pageSize: number = 10,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    this.placeholderCTEs.clear();

    if (isFactsResult(parserResult)) {
      // Simple case: just facts, use existing logic
      return this.processGellishQuery(
        parserResult.content,
        page,
        pageSize,
        filterOptions,
      );
    }

    if (isOrStatementsResult(parserResult)) {
      // OR statements: generate single query with OR clauses
      return this.processOrStatements(
        parserResult,
        page,
        pageSize,
        filterOptions,
      );
    }

    if (isOrBlocksResult(parserResult)) {
      // OR blocks: generate UNION queries
      return this.processOrBlocks(parserResult, page, pageSize, filterOptions);
    }

    throw new Error(`Unknown parser result type: ${parserResult.type}`);
  }

  /**
   * Process OR statements (| operator)
   * Generates a single SQL query with OR clauses between alternatives
   *
   * Example GEL:
   *   101 > 1190 > 201 |
   *   101 > 1191 > 201
   *
   * Generated SQL:
   *   WITH RECURSIVE ...CTEs...
   *   SELECT f.*
   *   FROM facts f
   *   WHERE ((alt1 conditions) AND (alt1 conditions))
   *      OR ((alt2 conditions) AND (alt2 conditions))
   */
  private async processOrStatements(
    parserResult: GELParserResult & {
      type: 'or_statements';
      content: GELParserResult[];
    },
    page: number,
    pageSize: number,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    this.placeholderCTEs.clear();
    this.placeholderPositions = [];
    const params: any = {};
    const orClauses: string[] = [];
    const allCTEs: string[] = [];

    // Add export filter clauses
    const baseFilterClauses: string[] = [];
    if (filterOptions) {
      const { filterClauses, filterParams } =
        this.buildFilterClauses(filterOptions);
      baseFilterClauses.push(...filterClauses);
      Object.assign(params, filterParams);
    }

    // Process each OR alternative
    for (let altIndex = 0; altIndex < parserResult.content.length; altIndex++) {
      const alternative = parserResult.content[altIndex];

      if (!isFactsResult(alternative)) {
        throw new Error(
          'OR statements can only contain direct facts, not nested OR structures',
        );
      }

      const altWhereClauses: string[] = [];

      // Process each fact in this alternative
      for (
        let factIndex = 0;
        factIndex < alternative.content.length;
        factIndex++
      ) {
        const fact = alternative.content[factIndex];
        const globalIndex = altIndex * 1000 + factIndex; // Unique indices across alternatives

        const { stmtParams, whereClause, cteQueries } =
          await this.generateSQLPattern(fact, globalIndex);

        Object.assign(params, stmtParams);
        if (cteQueries.length > 0) {
          allCTEs.push(...cteQueries);
        }
        if (whereClause) {
          altWhereClauses.push(whereClause);
        }
      }

      if (altWhereClauses.length > 0) {
        orClauses.push(`(${altWhereClauses.join(' AND ')})`);
      }
    }

    // Build CTE part
    const ctePart =
      allCTEs.length > 0 ? `WITH RECURSIVE\n  ${allCTEs.join(',\n  ')}\n` : '';

    // Combine OR clauses with filter clauses
    const allWhereClauses: string[] = [];
    if (orClauses.length > 0) {
      allWhereClauses.push(`(${orClauses.join(' OR ')})`);
    }
    if (baseFilterClauses.length > 0) {
      allWhereClauses.push(...baseFilterClauses);
    }

    const whereClausePart =
      allWhereClauses.length > 0
        ? `WHERE ${allWhereClauses.join(' AND ')}`
        : '';

    // Build variable columns for placeholder resolution
    const varColumns = this.buildVariableColumns();

    params.pageSize = pageSize;
    params.offset = (page - 1) * pageSize;

    const query = `
      ${ctePart}SELECT f.*${varColumns}
      FROM facts f
      ${whereClausePart}
      LIMIT $pageSize
      OFFSET $offset
    `;

    this.logger.debug('Generated OR Statements SQL Query:\n' + query);
    this.logger.debug('Query Params:', params);

    return { query, params };
  }

  /**
   * Process OR blocks (|| operator)
   * Generates UNION query combining multiple independent query blocks
   *
   * Example GEL:
   *   101 > 1190 > 1.?
   *   1.? > 5935 > 40043
   *   ||
   *   101 > 1191 > 2.?
   *   2.? > 5935 > 40043
   *
   * Generated SQL:
   *   (WITH RECURSIVE block0_ctes... SELECT f.* FROM facts f WHERE ...)
   *   UNION
   *   (WITH RECURSIVE block1_ctes... SELECT f.* FROM facts f WHERE ...)
   *   LIMIT ... OFFSET ...
   */
  private async processOrBlocks(
    parserResult: GELParserResult & {
      type: 'or_blocks';
      content: GELParserResult[];
    },
    page: number,
    pageSize: number,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    const unionQueries: string[] = [];
    const allParams: any = {};

    // Process each block as an independent query
    for (
      let blockIndex = 0;
      blockIndex < parserResult.content.length;
      blockIndex++
    ) {
      const block = parserResult.content[blockIndex];
      this.placeholderCTEs.clear(); // Reset placeholders for each block

      // Recursively process this block (could be facts, or_statements, or nested)
      const { query: blockQuery, params: blockParams } =
        await this.processBlockContent(block, blockIndex, filterOptions);

      // Merge params with block prefix to avoid collisions
      for (const [key, value] of Object.entries(blockParams)) {
        if (key !== 'pageSize' && key !== 'offset') {
          allParams[`block${blockIndex}_${key}`] = value;
        }
      }

      // Wrap each block query (without pagination - we paginate the final UNION)
      unionQueries.push(`(${blockQuery.replace(/LIMIT.*OFFSET.*/s, '')})`);
    }

    // Pagination params
    allParams.pageSize = pageSize;
    allParams.offset = (page - 1) * pageSize;

    // Combine with UNION (preserves duplicates that appear in multiple blocks)
    const query = `
      ${unionQueries.join('\nUNION\n')}
      LIMIT $pageSize
      OFFSET $offset
    `;

    this.logger.debug('Generated OR Blocks SQL Query:\n' + query);
    this.logger.debug('Query Params:', allParams);

    return { query, params: allParams };
  }

  /**
   * Process content of a single block within OR blocks
   * Handles both simple facts and nested or_statements
   */
  private async processBlockContent(
    block: GELParserResult,
    blockIndex: number,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    if (isFactsResult(block)) {
      // Simple facts block
      return this.processGellishQuery(block.content, 1, 1000, filterOptions);
    }

    if (isOrStatementsResult(block)) {
      // OR statements within this block
      return this.processOrStatements(block, 1, 1000, filterOptions);
    }

    throw new Error(`Unexpected block type in OR blocks: ${block.type}`);
  }

  /**
   * Generate SQL pattern for a single GEL statement
   * Handles basic fact patterns and placeholder detection
   *
   * Task 1.3: Now includes type expansion with recursive CTEs
   * Task 2.1: Now handles numbered placeholders (1.?, 2.?)
   * Supports: LH>REL>RH, ?>REL>RH, LH>REL>?, LH>?>RH (with subtype matching)
   * Supports: LH>REL>1.?, 1.?>REL>RH (numbered placeholders)
   *
   * @param statement - GEL fact statement
   * @param index - Statement index for generating unique parameter names
   * @returns SQL components (params, WHERE clause, CTE queries)
   */
  private async generateSQLPattern(
    statement: Fact,
    index: number,
  ): Promise<{ stmtParams: any; whereClause: string; cteQueries: string[] }> {
    const stmtParams: any = {};
    const whereClauses: string[] = [];
    const cteQueries: string[] = [];

    // Check which positions have placeholders (UIDs 1-99)
    const lhIsPlaceholder = this.isPlaceholderUID(statement.lh_object_uid);
    const rhIsPlaceholder = this.isPlaceholderUID(statement.rh_object_uid);
    const relIsPlaceholder = this.isPlaceholderUID(statement.rel_type_uid);

    // PASS 1: Generate CTEs for concrete (non-placeholder) positions
    // These CTEs expand types to include all descendants
    const concreteConstraints: string[] = [];

    if (!lhIsPlaceholder) {
      const cteName = `lh${index}_descendants`;
      const cte = this.generateDescendantsCTE(
        statement.lh_object_uid,
        `lh${index}`,
      );
      cteQueries.push(cte);
      concreteConstraints.push(
        `f.lh_object_uid IN (SELECT uid FROM ${cteName})`,
      );
    }

    if (!relIsPlaceholder) {
      const cteName = `rel${index}_descendants`;
      const cte = this.generateDescendantsCTE(
        statement.rel_type_uid,
        `rel${index}`,
      );
      cteQueries.push(cte);
      concreteConstraints.push(
        `f.rel_type_uid IN (SELECT uid FROM ${cteName})`,
      );
    }

    if (!rhIsPlaceholder) {
      const cteName = `rh${index}_descendants`;
      const cte = this.generateDescendantsCTE(
        statement.rh_object_uid,
        `rh${index}`,
      );
      cteQueries.push(cte);
      concreteConstraints.push(
        `f.rh_object_uid IN (SELECT uid FROM ${cteName})`,
      );
    }

    // PASS 2: Handle numbered placeholders
    // For first occurrence: create CTE using concrete constraints
    // For references: add constraint using existing CTE

    if (this.isNumberedPlaceholder(statement.lh_object_uid)) {
      const placeholderNum = statement.lh_object_uid;
      // Track position for variable column generation
      this.placeholderPositions.push({ placeholderNum, position: 'lh' });
      if (this.placeholderCTEs.has(placeholderNum)) {
        // Reference existing placeholder
        const placeholderCTE = this.placeholderCTEs.get(placeholderNum)!;
        whereClauses.push(
          `f.lh_object_uid IN (SELECT uid FROM ${placeholderCTE.varName})`,
        );
      } else {
        // First occurrence: create CTE to capture LH values
        const cteStr = this.generatePlaceholderCTE(
          placeholderNum,
          'lh',
          concreteConstraints,
        );
        cteQueries.push(cteStr);
        this.placeholderCTEs.set(placeholderNum, {
          varName: `placeholder_${placeholderNum}`,
          query: cteStr,
          dependencies: [index],
        });
      }
    }

    if (this.isNumberedPlaceholder(statement.rel_type_uid)) {
      const placeholderNum = statement.rel_type_uid;
      // Track position for variable column generation
      this.placeholderPositions.push({ placeholderNum, position: 'rel' });
      if (this.placeholderCTEs.has(placeholderNum)) {
        // Reference existing placeholder
        const placeholderCTE = this.placeholderCTEs.get(placeholderNum)!;
        whereClauses.push(
          `f.rel_type_uid IN (SELECT uid FROM ${placeholderCTE.varName})`,
        );
      } else {
        // First occurrence: create CTE to capture REL values
        const cteStr = this.generatePlaceholderCTE(
          placeholderNum,
          'rel',
          concreteConstraints,
        );
        cteQueries.push(cteStr);
        this.placeholderCTEs.set(placeholderNum, {
          varName: `placeholder_${placeholderNum}`,
          query: cteStr,
          dependencies: [index],
        });
      }
    }

    if (this.isNumberedPlaceholder(statement.rh_object_uid)) {
      const placeholderNum = statement.rh_object_uid;
      // Track position for variable column generation
      this.placeholderPositions.push({ placeholderNum, position: 'rh' });
      if (this.placeholderCTEs.has(placeholderNum)) {
        // Reference existing placeholder
        const placeholderCTE = this.placeholderCTEs.get(placeholderNum)!;
        whereClauses.push(
          `f.rh_object_uid IN (SELECT uid FROM ${placeholderCTE.varName})`,
        );
      } else {
        // First occurrence: create CTE to capture RH values
        const cteStr = this.generatePlaceholderCTE(
          placeholderNum,
          'rh',
          concreteConstraints,
        );
        cteQueries.push(cteStr);
        this.placeholderCTEs.set(placeholderNum, {
          varName: `placeholder_${placeholderNum}`,
          query: cteStr,
          dependencies: [index],
        });
      }
    }

    // Combine concrete constraints with placeholder references
    const finalConstraints = [...concreteConstraints, ...whereClauses];
    const whereClause =
      finalConstraints.length > 0 ? `(${finalConstraints.join(' AND ')})` : '';

    return { stmtParams, whereClause, cteQueries };
  }

  /**
   * Build export filter clauses for SQL WHERE conditions
   * Converts filter options to SQL predicates and parameters
   */
  private buildFilterClauses(filterOptions: ExportFilterOptions): {
    filterClauses: string[];
    filterParams: any;
  } {
    const filterClauses: string[] = [];
    const filterParams: any = {};

    // Collection filtering — include NULL collection_uid (public/legacy data)
    if (filterOptions.collections && filterOptions.collections.length > 0) {
      filterClauses.push(
        '(f.collection_uid = ANY($collections) OR f.collection_uid IS NULL)',
      );
      filterParams.collections = filterOptions.collections;
    }

    // Date range filtering (effective_from, fallback to created_at)
    if (filterOptions.dateRange?.start) {
      filterClauses.push(
        '(f.effective_from >= $startDate::date OR (f.effective_from IS NULL AND f.created_at >= $startDate::timestamp))',
      );
      // PostgreSQL accepts ISO date strings directly
      filterParams.startDate = filterOptions.dateRange.start.split('T')[0];
    }

    if (filterOptions.dateRange?.end) {
      filterClauses.push(
        '(f.effective_from <= $endDate::date OR (f.effective_from IS NULL AND f.created_at <= $endDate::timestamp))',
      );
      filterParams.endDate = filterOptions.dateRange.end.split('T')[0];
    }

    // Text search filtering on name fields
    if (filterOptions.search) {
      const { field, term, mode = 'contains' } = filterOptions.search;

      // Escape special ILIKE characters (%, _) in the search term
      const escapedTerm = term.replace(/[%_]/g, '\\$&');

      // Build ILIKE pattern based on mode
      let pattern: string;
      switch (mode) {
        case 'prefix':
          pattern = `${escapedTerm}%`;
          break;
        case 'fuzzy':
          // Simple fuzzy: wrap each character with wildcards for sequential matching
          pattern = '%' + escapedTerm.split('').join('%') + '%';
          break;
        case 'contains':
        default:
          pattern = `%${escapedTerm}%`;
          break;
      }

      filterClauses.push(`f.${field} ILIKE $searchTerm`);
      filterParams.searchTerm = pattern;
    }

    return { filterClauses, filterParams };
  }

  /**
   * Check if a UID represents a placeholder (1-99)
   * Placeholders are used for cross-statement variable references
   */
  private isPlaceholderUID(uid: number): boolean {
    return uid >= 1 && uid <= 99;
  }

  /**
   * Check if a UID represents a numbered placeholder (1.?, 2.?, etc.)
   * Numbered placeholders create CTEs for multi-statement queries
   *
   * Note: After parsing, both `?` and `1.?` can produce UID=1, so we can't
   * distinguish them. We treat all placeholder UIDs (1-99) as trackable.
   */
  private isNumberedPlaceholder(uid: number): boolean {
    return uid >= 1 && uid <= 99;
  }

  /**
   * Build variable columns for SELECT clause based on tracked placeholder positions
   * Returns SQL fragment like ", f.rh_object_uid as var_1, f.lh_object_uid as var_2"
   */
  private buildVariableColumns(): string {
    if (this.placeholderPositions.length === 0) {
      return '';
    }

    const fieldMap = {
      lh: 'lh_object_uid',
      rel: 'rel_type_uid',
      rh: 'rh_object_uid',
    };

    // Deduplicate by placeholder number (use first occurrence position)
    const seenPlaceholders = new Set<number>();
    const columns: string[] = [];

    for (const pos of this.placeholderPositions) {
      if (!seenPlaceholders.has(pos.placeholderNum)) {
        seenPlaceholders.add(pos.placeholderNum);
        const field = fieldMap[pos.position];
        columns.push(`f.${field} as var_${pos.placeholderNum}`);
      }
    }

    return columns.length > 0 ? ', ' + columns.join(', ') : '';
  }

  /**
   * Generate a placeholder CTE that captures results from a statement
   * Used for numbered placeholders like 1.?, 2.?
   *
   * Example: For "101 > 1190 > 1.?", generates:
   * placeholder_1 AS (
   *   SELECT f.rh_object_uid as uid
   *   FROM facts f
   *   WHERE f.lh_object_uid IN (SELECT uid FROM lh0_descendants)
   *     AND f.rel_type_uid IN (SELECT uid FROM rel0_descendants)
   * )
   *
   * @param placeholderNum - Placeholder number (1, 2, etc.)
   * @param position - Which position defines this placeholder ('lh', 'rel', 'rh')
   * @param existingConstraints - Already-built WHERE clauses for this statement
   * @returns CTE definition
   */
  private generatePlaceholderCTE(
    placeholderNum: number,
    position: 'lh' | 'rel' | 'rh',
    existingConstraints: string[],
  ): string {
    const varName = `placeholder_${placeholderNum}`;
    const fieldMap = {
      lh: 'lh_object_uid',
      rel: 'rel_type_uid',
      rh: 'rh_object_uid',
    };
    const field = fieldMap[position];

    // Build constraints excluding the placeholder position
    const constraints = [...existingConstraints];

    // The CTE selects the UIDs that match from the specified field
    const whereClause =
      constraints.length > 0 ? `WHERE ${constraints.join(' AND ')}` : '';

    return `${varName} AS (
      SELECT DISTINCT f.${field} as uid
      FROM facts f
      ${whereClause}
    )`;
  }

  /**
   * Generate recursive CTE for finding all descendants of a type
   * Used for type expansion in subtype-aware queries
   *
   * Example: Query for "pump" will also match "centrifugal pump", "rotary pump", etc.
   *
   * Strategy:
   * 1. Base case: Include the UID itself
   * 2. Recursive: Find all facts where rh_object_uid = current uid and rel_type = 1146 (specialization)
   * 3. Cycle prevention: Ensure lh_object_uid != current uid
   *
   * @param uid - Root type UID
   * @param paramName - Parameter name for CTE (without _descendants suffix)
   * @returns SQL CTE definition (without WITH RECURSIVE prefix)
   */
  private generateDescendantsCTE(uid: number, paramName: string): string {
    return `${paramName}_descendants AS (
      SELECT ${uid}::BIGINT as uid
      UNION ALL
      SELECT f.lh_object_uid
      FROM facts f
      INNER JOIN ${paramName}_descendants d ON f.rh_object_uid = d.uid
      WHERE f.rel_type_uid = 1146
        AND f.lh_object_uid != d.uid
    )`;
  }

  /**
   * Generate recursive CTE for finding all ancestors (lineage)
   * Used for taxonomic queries (^UID notation)
   *
   * Example: ^40043.pump returns all ancestor types of pump
   */
  private generateLineageCTE(uid: number, varName: string): string {
    // TODO: Implement in Task 3.1 - Lineage queries
    return `
      ${varName}_lineage AS (
        SELECT
          f.lh_object_uid,
          f.rh_object_uid as ancestor_uid,
          1 as depth,
          ARRAY[f.fact_uid] as path
        FROM facts f
        WHERE f.lh_object_uid = ${uid}
          AND f.rel_type_uid = 1146

        UNION ALL

        SELECT
          f.lh_object_uid,
          f.rh_object_uid,
          l.depth + 1,
          l.path || f.fact_uid
        FROM facts f
        INNER JOIN ${varName}_lineage l ON f.lh_object_uid = l.ancestor_uid
        WHERE f.rel_type_uid = 1146
          AND NOT f.fact_uid = ANY(l.path)
          AND l.depth < 50  -- reasonable depth limit
      )
    `;
  }

  /**
   * Generate recursive CTE for finding all descendants (subtype cone)
   * Used for taxonomic queries (vUID notation)
   *
   * Example: v40043.pump returns all subtypes of pump
   */
  private generateConeCTE(
    uid: number,
    varName: string,
    levels?: { min?: number; max?: number },
  ): string {
    // TODO: Implement in Task 3.2 - Subtype cone queries
    const depthConstraint = levels
      ? `AND d.depth BETWEEN ${levels.min || 1} AND ${levels.max || 50}`
      : '';

    return `
      ${varName}_cone AS (
        SELECT
          f.lh_object_uid as descendant_uid,
          1 as depth
        FROM facts f
        WHERE f.rh_object_uid = ${uid}
          AND f.rel_type_uid = 1146

        UNION ALL

        SELECT
          f.lh_object_uid,
          c.depth + 1
        FROM facts f
        INNER JOIN ${varName}_cone c ON f.rh_object_uid = c.descendant_uid
        WHERE f.rel_type_uid = 1146
          AND c.depth < 50
          ${depthConstraint}
      )
    `;
  }

  /**
   * Build a SQL query using only filter options (no GEL query)
   * This is used for traditional export filtering
   *
   * @param filterOptions - Optional export filter options
   * @param page - Page number for pagination
   * @param pageSize - Number of results per page
   * @returns Object containing SQL query string and parameters
   */
  buildFilterOnlyQuery(
    filterOptions?: ExportFilterOptions,
    page: number = 1,
    pageSize: number = 20,
  ): { query: string; params: any } {
    const params: any = {};

    // Build filter clauses if options provided
    let whereClause = '';
    if (filterOptions) {
      const { filterClauses, filterParams } =
        this.buildFilterClauses(filterOptions);
      if (filterClauses.length > 0) {
        whereClause = `WHERE ${filterClauses.join(' AND ')}`;
      }
      Object.assign(params, filterParams);
    }

    // Build the query - select all facts with optional filters
    const query = `
      SELECT f.*
      FROM facts f
      ${whereClause}
      ORDER BY f.created_at DESC
      LIMIT $pageSize
      OFFSET $offset
    `;

    params.pageSize = pageSize;
    params.offset = (page - 1) * pageSize;

    return { query, params };
  }
}
