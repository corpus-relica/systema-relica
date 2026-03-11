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

    // Multi-statement queries use per-statement JOIN architecture
    if (gellishStatements.length > 1) {
      return this.processMultiStatementQuery(
        gellishStatements,
        page,
        pageSize,
        filterOptions,
      );
    }

    // Single statement or empty: existing single-table logic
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

    // Process single statement (multi-statement dispatched above)
    for (let i = 0; i < gellishStatements.length; i++) {
      const { whereClause, stmtParams, cteQueries } =
        await this.generateSQLPattern(gellishStatements[i], i, false);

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
      const isMultiStmt = alternative.content.length > 1;
      for (
        let factIndex = 0;
        factIndex < alternative.content.length;
        factIndex++
      ) {
        const fact = alternative.content[factIndex];
        const globalIndex = altIndex * 1000 + factIndex; // Unique indices across alternatives

        const { stmtParams, whereClause, cteQueries } =
          await this.generateSQLPattern(fact, globalIndex, isMultiStmt);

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
   *   101 > 1190 > ?1
   *   ?1 > 5935 > 40043
   *   ||
   *   101 > 1191 > ?2
   *   ?2 > 5935 > 40043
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
   * Analyze multi-statement query to classify each statement and build
   * a placeholder dependency graph.
   */
  private analyzeStatements(
    gellishStatements: Fact[],
  ): {
    index: number;
    definesPlaceholders: Map<number, 'lh' | 'rel' | 'rh'>;
    referencesPlaceholders: Map<number, 'lh' | 'rel' | 'rh'>;
    concretePositions: Array<{ position: 'lh' | 'rel' | 'rh'; uid: number }>;
  }[] {
    // First pass: find where each placeholder is first defined
    const firstOccurrence = new Map<number, number>(); // placeholder# → stmt index
    for (let i = 0; i < gellishStatements.length; i++) {
      const stmt = gellishStatements[i];
      for (const { uid } of [
        { uid: stmt.lh_object_uid },
        { uid: stmt.rel_type_uid },
        { uid: stmt.rh_object_uid },
      ]) {
        if (this.isNumberedPlaceholder(uid) && !firstOccurrence.has(uid)) {
          firstOccurrence.set(uid, i);
        }
      }
    }

    // Second pass: classify each statement
    return gellishStatements.map((stmt, i) => {
      const definesPlaceholders = new Map<number, 'lh' | 'rel' | 'rh'>();
      const referencesPlaceholders = new Map<number, 'lh' | 'rel' | 'rh'>();
      const concretePositions: Array<{ position: 'lh' | 'rel' | 'rh'; uid: number }> = [];

      for (const { key, uid } of [
        { key: 'lh' as const, uid: stmt.lh_object_uid },
        { key: 'rel' as const, uid: stmt.rel_type_uid },
        { key: 'rh' as const, uid: stmt.rh_object_uid },
      ]) {
        if (this.isNumberedPlaceholder(uid)) {
          if (firstOccurrence.get(uid) === i) {
            definesPlaceholders.set(uid, key);
          } else {
            referencesPlaceholders.set(uid, key);
          }
        } else {
          concretePositions.push({ position: key, uid });
        }
      }

      return { index: i, definesPlaceholders, referencesPlaceholders, concretePositions };
    });
  }

  /**
   * Process multi-statement GEL queries using CTE-chain resolution.
   *
   * Instead of cross-joining fact table aliases, this approach:
   * 1. Computes placeholder value sets via independent CTEs (small indexed scans)
   * 2. Links related placeholders through linking CTEs
   * 3. Final SELECT joins to linking/placeholder CTEs for variable columns
   *
   * No cross joins — scales linearly with statement count.
   */
  private async processMultiStatementQuery(
    gellishStatements: Fact[],
    page: number,
    pageSize: number,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    const params: any = {};
    const ctes: string[] = [];
    const fieldMap: Record<string, string> = {
      lh: 'lh_object_uid',
      rel: 'rel_type_uid',
      rh: 'rh_object_uid',
    };

    const analyses = this.analyzeStatements(gellishStatements);
    const lastIdx = gellishStatements.length - 1;

    // Track placeholder positions for resolveVariables compatibility
    for (const analysis of analyses) {
      for (const [num, pos] of analysis.definesPlaceholders) {
        this.placeholderPositions.push({ placeholderNum: num, position: pos });
      }
      for (const [num, pos] of analysis.referencesPlaceholders) {
        this.placeholderPositions.push({ placeholderNum: num, position: pos });
      }
    }

    // Phase 0: Generate descendant CTEs for ALL concrete positions across all statements
    // Map: "position_stmtIndex" → CTE name (e.g., "rel0_descendants")
    for (let i = 0; i < gellishStatements.length; i++) {
      const analysis = analyses[i];
      for (const { position, uid } of analysis.concretePositions) {
        const cteName = `${position}${i}`;
        ctes.push(this.generateDescendantsCTE(uid, cteName));
      }
    }

    // Phase 1: Generate placeholder value CTEs from defining statements
    // ph_N AS (SELECT DISTINCT f.{field} as uid FROM facts f WHERE <concrete constraints>)
    // Track: placeholder# → { cteName, definingPosition }
    const placeholderCTENames = new Map<number, string>();
    const placeholderDefPositions = new Map<number, 'lh' | 'rel' | 'rh'>();

    for (const analysis of analyses) {
      if (analysis.definesPlaceholders.size === 0) continue;
      if (analysis.referencesPlaceholders.size > 0) continue; // linking/result, handled in phase 2

      // Pure defining statement — generate ph_N CTEs
      for (const [phNum, phPos] of analysis.definesPlaceholders) {
        const constraints: string[] = [];
        for (const { position } of analysis.concretePositions) {
          const descCTE = `${position}${analysis.index}_descendants`;
          constraints.push(`f.${fieldMap[position]} IN (SELECT uid FROM ${descCTE})`);
        }

        const phField = fieldMap[phPos];
        const cteName = `ph_${phNum}`;
        const whereClause = constraints.length > 0
          ? `WHERE ${constraints.join(' AND ')}`
          : '';

        ctes.push(`${cteName} AS (
      SELECT DISTINCT f.${phField} as uid
      FROM facts f
      ${whereClause}
    )`);

        placeholderCTENames.set(phNum, cteName);
        placeholderDefPositions.set(phNum, phPos);
      }
    }

    // Phase 2: Generate linking CTEs for statements that reference existing placeholders
    // (excluding the result statement which is handled in phase 3)
    // linked_N carries forward all placeholder UIDs it knows about
    let lastLinkedCTE: string | null = null;
    let lastLinkedColumns = new Map<number, string>(); // ph# → column alias in linked CTE

    for (const analysis of analyses) {
      if (analysis.index === lastIdx) continue; // result handled in phase 3
      if (analysis.referencesPlaceholders.size === 0) continue; // pure defining, handled in phase 1

      // This statement references at least one existing placeholder
      // It may also define new ones
      const cteName = `linked_${analysis.index}`;
      const selectColumns: string[] = [];
      const newLinkedColumns = new Map<number, string>();
      const constraints: string[] = [];

      // Add concrete constraints for this statement
      for (const { position } of analysis.concretePositions) {
        const descCTE = `${position}${analysis.index}_descendants`;
        constraints.push(`f.${fieldMap[position]} IN (SELECT uid FROM ${descCTE})`);
      }

      // Referenced placeholders: constrain via ph_N or propagated from prior linked CTE
      for (const [phNum, phPos] of analysis.referencesPlaceholders) {
        const phField = fieldMap[phPos];
        if (lastLinkedCTE && lastLinkedColumns.has(phNum)) {
          // Already in the linked chain — JOIN condition handled below
          constraints.push(`f.${phField} = prev.${lastLinkedColumns.get(phNum)}`);
        } else if (placeholderCTENames.has(phNum)) {
          constraints.push(`f.${phField} IN (SELECT uid FROM ${placeholderCTENames.get(phNum)})`);
        }
        // Propagate this placeholder
        const colAlias = `ph${phNum}_uid`;
        selectColumns.push(`f.${phField} as ${colAlias}`);
        newLinkedColumns.set(phNum, colAlias);
      }

      // Defined placeholders in this statement (new ones)
      for (const [phNum, phPos] of analysis.definesPlaceholders) {
        const phField = fieldMap[phPos];
        const colAlias = `ph${phNum}_uid`;
        selectColumns.push(`f.${phField} as ${colAlias}`);
        newLinkedColumns.set(phNum, colAlias);
        placeholderDefPositions.set(phNum, phPos);
      }

      // Propagate columns from prior linked CTE that aren't already included
      if (lastLinkedCTE) {
        for (const [phNum, colAlias] of lastLinkedColumns) {
          if (!newLinkedColumns.has(phNum)) {
            selectColumns.push(`prev.${colAlias}`);
            newLinkedColumns.set(phNum, colAlias);
          }
        }
      }

      const fromClause = lastLinkedCTE
        ? `FROM facts f\n      JOIN ${lastLinkedCTE} prev ON TRUE`
        : 'FROM facts f';
      const whereClause = constraints.length > 0
        ? `WHERE ${constraints.join('\n        AND ')}`
        : '';

      ctes.push(`${cteName} AS (
      SELECT DISTINCT ${selectColumns.join(', ')}
      ${fromClause}
      ${whereClause}
    )`);

      lastLinkedCTE = cteName;
      lastLinkedColumns = newLinkedColumns;
      // Update placeholder CTE names to point to linked CTE columns
      for (const [phNum] of newLinkedColumns) {
        placeholderCTENames.set(phNum, cteName);
      }
    }

    // Phase 3: Generate final SELECT for the result statement (last statement)
    const resultAnalysis = analyses[lastIdx];
    const resultWhere: string[] = [];
    const varColumns: string[] = [];
    let resultJoin = '';

    // Apply filter options to result statement
    if (filterOptions) {
      const { filterClauses, filterParams } = this.buildFilterClauses(filterOptions);
      resultWhere.push(...filterClauses);
      Object.assign(params, filterParams);
    }

    // Concrete constraints on the result statement
    for (const { position } of resultAnalysis.concretePositions) {
      const descCTE = `${position}${lastIdx}_descendants`;
      resultWhere.push(`f.${fieldMap[position]} IN (SELECT uid FROM ${descCTE})`);
    }

    // Referenced placeholders in result statement
    // Track which placeholders get var columns from the result's own fields
    const resultVarFromField = new Set<number>();

    const resultJoinConditions: string[] = [];
    for (const [phNum, phPos] of resultAnalysis.referencesPlaceholders) {
      const phField = fieldMap[phPos];
      if (lastLinkedCTE && lastLinkedColumns.has(phNum)) {
        // Join to linked CTE on this placeholder
        resultJoinConditions.push(`f.${phField} = l.${lastLinkedColumns.get(phNum)}`);
        // Var column from f.field (equal to l.col due to JOIN)
        varColumns.push(`f.${phField} as var_${phNum}`);
        resultVarFromField.add(phNum);
      } else if (placeholderCTENames.has(phNum)) {
        resultWhere.push(`f.${phField} IN (SELECT uid FROM ${placeholderCTENames.get(phNum)})`);
        // Var column from f.* since result fact field IS the placeholder value
        varColumns.push(`f.${phField} as var_${phNum}`);
        resultVarFromField.add(phNum);
      }
    }

    if (resultJoinConditions.length > 0) {
      resultJoin = `JOIN ${lastLinkedCTE} l ON ${resultJoinConditions.join(' AND ')}`;
    }

    // Defined placeholders in result statement → var columns from f.*
    for (const [phNum, phPos] of resultAnalysis.definesPlaceholders) {
      varColumns.push(`f.${fieldMap[phPos]} as var_${phNum}`);
      placeholderDefPositions.set(phNum, phPos);
    }

    // Variable columns for placeholders from prior statements that aren't
    // already covered by result's own fields — pull from linked CTE
    if (lastLinkedCTE && resultJoinConditions.length > 0) {
      for (const [phNum, colAlias] of lastLinkedColumns) {
        if (!resultAnalysis.definesPlaceholders.has(phNum) &&
            !resultVarFromField.has(phNum)) {
          varColumns.push(`l.${colAlias} as var_${phNum}`);
        }
      }
    }

    const ctePart = ctes.length > 0 ? `WITH RECURSIVE\n  ${ctes.join(',\n  ')}\n` : '';
    const whereClausePart = resultWhere.length > 0
      ? `WHERE ${resultWhere.join(' AND ')}`
      : '';
    const varColumnsPart = varColumns.length > 0 ? ', ' + varColumns.join(', ') : '';

    params.pageSize = pageSize;
    params.offset = (page - 1) * pageSize;

    const query = `
      ${ctePart}SELECT f.*${varColumnsPart}
      FROM facts f
      ${resultJoin}
      ${whereClausePart}
      LIMIT $pageSize
      OFFSET $offset
    `;

    this.logger.debug('Generated Multi-Statement SQL Query:\n' + query);
    this.logger.debug('Query Params:', params);

    return { query, params };
  }

  /**
   * Generate SQL pattern for a single GEL statement
   * Handles basic fact patterns and placeholder detection
   *
   * Task 1.3: Now includes type expansion with recursive CTEs
   * Task 2.1: Now handles numbered placeholders (?1, ?2)
   * Supports: LH>REL>RH, ?>REL>RH, LH>REL>?, LH>?>RH (with subtype matching)
   * Supports: LH>REL>?1, ?1>REL>RH (numbered placeholders)
   *
   * @param statement - GEL fact statement
   * @param index - Statement index for generating unique parameter names
   * @returns SQL components (params, WHERE clause, CTE queries)
   */
  private async generateSQLPattern(
    statement: Fact,
    index: number,
    isMultiStatement: boolean = false,
  ): Promise<{ stmtParams: any; whereClause: string; cteQueries: string[] }> {
    const stmtParams: any = {};
    const whereClauses: string[] = [];
    const cteQueries: string[] = [];
    let createdNewPlaceholder = false;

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
        createdNewPlaceholder = true;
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
        createdNewPlaceholder = true;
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
        createdNewPlaceholder = true;
      }
    }

    // In multi-statement queries, a "binding-only" statement (creates new
    // placeholders but doesn't reference existing ones) should NOT add its
    // concrete constraints to the main WHERE — they're already captured
    // inside the placeholder CTE.  Only the placeholder reference clauses
    // from "result" statements belong in the main WHERE.
    const isBindingOnly =
      isMultiStatement && createdNewPlaceholder && whereClauses.length === 0;
    const finalConstraints = isBindingOnly
      ? [] // concrete constraints consumed by placeholder CTE
      : [...concreteConstraints, ...whereClauses];
    const whereClause =
      finalConstraints.length > 0 ? `(${finalConstraints.join(' AND ')})` : '';

    return { stmtParams, whereClause, cteQueries };
  }

  /**
   * Build export filter clauses for SQL WHERE conditions
   * Converts filter options to SQL predicates and parameters
   */
  private buildFilterClauses(filterOptions: ExportFilterOptions, alias: string = 'f'): {
    filterClauses: string[];
    filterParams: any;
  } {
    const filterClauses: string[] = [];
    const filterParams: any = {};

    // Collection filtering — include NULL collection_uid (public/legacy data)
    if (filterOptions.collections && filterOptions.collections.length > 0) {
      filterClauses.push(
        `(${alias}.collection_uid = ANY($collections) OR ${alias}.collection_uid IS NULL)`,
      );
      filterParams.collections = filterOptions.collections;
    }

    // Date range filtering (effective_from, fallback to created_at)
    if (filterOptions.dateRange?.start) {
      filterClauses.push(
        `(${alias}.effective_from >= $startDate::date OR (${alias}.effective_from IS NULL AND ${alias}.created_at >= $startDate::timestamp))`,
      );
      // PostgreSQL accepts ISO date strings directly
      filterParams.startDate = filterOptions.dateRange.start.split('T')[0];
    }

    if (filterOptions.dateRange?.end) {
      filterClauses.push(
        `(${alias}.effective_from <= $endDate::date OR (${alias}.effective_from IS NULL AND ${alias}.created_at <= $endDate::timestamp))`,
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

      filterClauses.push(`${alias}.${field} ILIKE $searchTerm`);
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
   * Check if a UID represents a numbered placeholder (?1, ?2, etc.)
   * Numbered placeholders create CTEs for multi-statement queries
   *
   * Note: After parsing, both `?` and `?1` can produce UID=1, so we can't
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

    // Use last occurrence position for each placeholder.
    // In multi-statement queries, result facts come from the last statement
    // referencing each placeholder, so its position reflects the actual column.
    const placeholderMap = new Map<number, string>();

    for (const pos of this.placeholderPositions) {
      const field = fieldMap[pos.position];
      placeholderMap.set(
        pos.placeholderNum,
        `f.${field} as var_${pos.placeholderNum}`,
      );
    }

    const columns = Array.from(placeholderMap.values());
    return columns.length > 0 ? ', ' + columns.join(', ') : '';
  }

  /**
   * Generate a placeholder CTE that captures results from a statement
   * Used for numbered placeholders like ?1, ?2
   *
   * Example: For "101 > 1190 > ?1", generates:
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
