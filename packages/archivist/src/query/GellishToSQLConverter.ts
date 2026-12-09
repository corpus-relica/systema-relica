import { Injectable, Logger } from "@nestjs/common";
import { CacheService } from "../cache/cache.service";
import {
  GELAtom,
  GELIRResult,
  Position,
  isEntityRef,
  isVariableRef,
  isLiteral,
  isFactsIRResult,
  isOrStatementsIRResult,
  isOrBlocksIRResult,
} from "./gel-ir";
import { ExportFilterOptions } from "./query.service";
import { isUid, Uid } from "@relica/types";

interface PlaceholderCTE {
  varName: string;
  query: string;
  dependencies: number[];
}

interface PlaceholderPosition {
  placeholderNum: number;
  position: "lh" | "rel" | "rh";
}

/**
 * A UID as a SQL text literal ('4800', '#34E-1'). UID columns are text, so an
 * unquoted UID is an error ("text = integer"). Refuses anything that isn't a
 * UID, so nothing else can reach the SQL text.
 */
function sqlUid(uid: Uid): string {
  if (!isUid(uid)) throw new Error(`Not a UID: ${String(uid)}`);
  return `'${uid}'`;
}

@Injectable()
export class GellishToSQLConverter {
  private placeholderCTEs: Map<number, PlaceholderCTE> = new Map();
  private placeholderPositions: PlaceholderPosition[] = [];
  private readonly logger = new Logger(GellishToSQLConverter.name);

  constructor(private readonly cacheService: CacheService) {}

  /**
   * Main entry point for processing GEL queries into SQL
   * Converts an array of GELAtom statements into a PostgreSQL query with CTEs
   */
  async processGellishQuery(
    gellishStatements: GELAtom[],
    page: number = 1,
    pageSize: number = 10,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    this.placeholderCTEs.clear();
    this.placeholderPositions = [];

    // Validate: negated atoms with non-anonymous variables need positive atoms to define them
    for (const stmt of gellishStatements) {
      if (!stmt.negate) continue;
      for (const posKey of ["lh", "rel", "rh"] as const) {
        const pos = stmt[posKey] as Position;
        if (isVariableRef(pos) && !pos.anonymous) {
          const hasPositiveDef = gellishStatements.some(
            (s) =>
              !s.negate &&
              (["lh", "rel", "rh"] as const).some((pk) => {
                const p = s[pk] as Position;
                return isVariableRef(p) && p.id === pos.id;
              }),
          );
          if (!hasPositiveDef) {
            const idx = gellishStatements.indexOf(stmt);
            throw new Error(
              `Negated statement at index ${idx} cannot define new placeholder(s): ?${pos.id}`,
            );
          }
        }
      }
    }

    // Multi-statement queries use CTE-chain resolution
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

    if (filterOptions) {
      const { filterClauses, filterParams } =
        this.buildFilterClauses(filterOptions);
      allWhereClauses.push(...filterClauses);
      Object.assign(params, filterParams);
    }

    for (let i = 0; i < gellishStatements.length; i++) {
      if (gellishStatements[i].negate) {
        const { notExistsClause, notExistsCTEs } = this.generateNegatedPattern(
          gellishStatements[i],
          i,
        );
        allWhereClauses.push(notExistsClause);
        ctes.push(...notExistsCTEs);
        continue;
      }

      const { whereClause, stmtParams, cteQueries } = this.generateSQLPattern(
        gellishStatements[i],
        i,
        false,
      );

      if (whereClause) {
        allWhereClauses.push(whereClause);
      }

      if (cteQueries && cteQueries.length > 0) {
        ctes.push(...cteQueries);
      }

      Object.assign(params, stmtParams);
    }

    const ctePart =
      ctes.length > 0 ? `WITH RECURSIVE\n  ${ctes.join(",\n  ")}\n` : "";

    const whereClausePart =
      allWhereClauses.length > 0
        ? `WHERE ${allWhereClauses.join(" AND ")}`
        : "";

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

    this.logger.debug("Generated SQL Query:\n" + query);
    this.logger.debug("Query Params:", params);

    return { query, params };
  }

  /**
   * Process a parsed GEL IR result structure
   * Dispatches to appropriate handler based on result type
   */
  async processParserResult(
    parserResult: GELIRResult,
    page: number = 1,
    pageSize: number = 10,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    this.placeholderCTEs.clear();

    if (isFactsIRResult(parserResult)) {
      return this.processGellishQuery(
        parserResult.content,
        page,
        pageSize,
        filterOptions,
      );
    }

    if (isOrStatementsIRResult(parserResult)) {
      return this.processOrStatements(
        parserResult,
        page,
        pageSize,
        filterOptions,
      );
    }

    if (isOrBlocksIRResult(parserResult)) {
      return this.processOrBlocks(parserResult, page, pageSize, filterOptions);
    }

    throw new Error(`Unknown parser result type: ${parserResult.type}`);
  }

  /**
   * Process OR statements (| operator)
   */
  private async processOrStatements(
    parserResult: GELIRResult & {
      type: "or_statements";
      content: GELIRResult[];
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

    const baseFilterClauses: string[] = [];
    if (filterOptions) {
      const { filterClauses, filterParams } =
        this.buildFilterClauses(filterOptions);
      baseFilterClauses.push(...filterClauses);
      Object.assign(params, filterParams);
    }

    for (let altIndex = 0; altIndex < parserResult.content.length; altIndex++) {
      const alternative = parserResult.content[altIndex];

      if (!isFactsIRResult(alternative)) {
        throw new Error(
          "OR statements can only contain direct facts, not nested OR structures",
        );
      }

      const altWhereClauses: string[] = [];
      const positiveAtoms = alternative.content.filter(
        (a: GELAtom) => !a.negate,
      );
      const isMultiStmt = positiveAtoms.length > 1;

      for (
        let factIndex = 0;
        factIndex < alternative.content.length;
        factIndex++
      ) {
        const altAtom = alternative.content[factIndex] as GELAtom;
        const globalIndex = altIndex * 1000 + factIndex;

        if (altAtom.negate) {
          const { notExistsClause, notExistsCTEs } =
            this.generateNegatedPattern(altAtom, globalIndex);
          if (notExistsCTEs.length > 0) {
            allCTEs.push(...notExistsCTEs);
          }
          altWhereClauses.push(notExistsClause);
          continue;
        }

        const { stmtParams, whereClause, cteQueries } = this.generateSQLPattern(
          altAtom,
          globalIndex,
          isMultiStmt,
        );

        Object.assign(params, stmtParams);
        if (cteQueries.length > 0) {
          allCTEs.push(...cteQueries);
        }
        if (whereClause) {
          altWhereClauses.push(whereClause);
        }
      }

      if (altWhereClauses.length > 0) {
        orClauses.push(`(${altWhereClauses.join(" AND ")})`);
      }
    }

    const ctePart =
      allCTEs.length > 0 ? `WITH RECURSIVE\n  ${allCTEs.join(",\n  ")}\n` : "";

    const allWhereClauses: string[] = [];
    if (orClauses.length > 0) {
      allWhereClauses.push(`(${orClauses.join(" OR ")})`);
    }
    if (baseFilterClauses.length > 0) {
      allWhereClauses.push(...baseFilterClauses);
    }

    const whereClausePart =
      allWhereClauses.length > 0
        ? `WHERE ${allWhereClauses.join(" AND ")}`
        : "";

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

    this.logger.debug("Generated OR Statements SQL Query:\n" + query);
    this.logger.debug("Query Params:", params);

    return { query, params };
  }

  /**
   * Process OR blocks (|| operator)
   */
  private async processOrBlocks(
    parserResult: GELIRResult & {
      type: "or_blocks";
      content: GELIRResult[];
    },
    page: number,
    pageSize: number,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    const unionQueries: string[] = [];
    const allParams: any = {};

    for (
      let blockIndex = 0;
      blockIndex < parserResult.content.length;
      blockIndex++
    ) {
      const block = parserResult.content[blockIndex];
      this.placeholderCTEs.clear();

      const { query: blockQuery, params: blockParams } =
        await this.processBlockContent(block, blockIndex, filterOptions);

      for (const [key, value] of Object.entries(blockParams)) {
        if (key !== "pageSize" && key !== "offset") {
          allParams[`block${blockIndex}_${key}`] = value;
        }
      }

      unionQueries.push(`(${blockQuery.replace(/LIMIT.*OFFSET.*/s, "")})`);
    }

    allParams.pageSize = pageSize;
    allParams.offset = (page - 1) * pageSize;

    const query = `
      ${unionQueries.join("\nUNION\n")}
      LIMIT $pageSize
      OFFSET $offset
    `;

    this.logger.debug("Generated OR Blocks SQL Query:\n" + query);
    this.logger.debug("Query Params:", allParams);

    return { query, params: allParams };
  }

  /**
   * Process content of a single block within OR blocks
   */
  private async processBlockContent(
    block: GELIRResult,
    blockIndex: number,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    if (isFactsIRResult(block)) {
      return this.processGellishQuery(block.content, 1, 1000, filterOptions);
    }

    if (isOrStatementsIRResult(block)) {
      return this.processOrStatements(block, 1, 1000, filterOptions);
    }

    throw new Error(`Unexpected block type in OR blocks: ${block.type}`);
  }

  /**
   * Analyze multi-statement query to classify each statement and build
   * a placeholder dependency graph. Uses Position.kind checks instead
   * of UID range hacks.
   */
  private analyzeStatements(gellishStatements: GELAtom[]): {
    index: number;
    negate: boolean;
    definesPlaceholders: Map<number, "lh" | "rel" | "rh">;
    referencesPlaceholders: Map<number, "lh" | "rel" | "rh">;
    concretePositions: Array<{
      position: "lh" | "rel" | "rh";
      uid: Uid;
      exact?: boolean;
    }>;
  }[] {
    const positions: ("lh" | "rel" | "rh")[] = ["lh", "rel", "rh"];

    // First pass: find where each variable is first defined (positive atoms only)
    const firstOccurrence = new Map<number, number>();
    for (let i = 0; i < gellishStatements.length; i++) {
      const stmt = gellishStatements[i];
      if (stmt.negate) continue;
      for (const posKey of positions) {
        const pos = stmt[posKey] as Position;
        if (isVariableRef(pos) && !firstOccurrence.has(pos.id)) {
          firstOccurrence.set(pos.id, i);
        }
      }
    }

    // Second pass: classify each statement
    const analyses = gellishStatements.map((stmt, i) => {
      const definesPlaceholders = new Map<number, "lh" | "rel" | "rh">();
      const referencesPlaceholders = new Map<number, "lh" | "rel" | "rh">();
      const concretePositions: Array<{
        position: "lh" | "rel" | "rh";
        uid: Uid;
        exact?: boolean;
      }> = [];

      for (const posKey of positions) {
        const pos = stmt[posKey] as Position;

        if (isVariableRef(pos)) {
          if (pos.anonymous) {
            continue;
          }

          if (firstOccurrence.get(pos.id) === i) {
            definesPlaceholders.set(pos.id, posKey);
          } else {
            referencesPlaceholders.set(pos.id, posKey);
          }
        } else if (isEntityRef(pos)) {
          concretePositions.push({
            position: posKey,
            uid: pos.uid,
            exact: pos.matchMode === "exact",
          });
        } else if (isLiteral(pos)) {
          throw new Error(
            "String literals are parsed but not yet executable in SQL planning",
          );
        }
      }

      return {
        index: i,
        negate: !!stmt.negate,
        definesPlaceholders,
        referencesPlaceholders,
        concretePositions,
      };
    });

    // Validate: negated atoms cannot introduce placeholders not defined by positive atoms
    for (const analysis of analyses) {
      if (!analysis.negate) continue;

      const undefinedPhs: number[] = [];
      for (const posKey of positions) {
        const pos = gellishStatements[analysis.index][posKey] as Position;
        if (
          isVariableRef(pos) &&
          !pos.anonymous &&
          !firstOccurrence.has(pos.id)
        ) {
          undefinedPhs.push(pos.id);
        }
      }

      if (undefinedPhs.length > 0) {
        throw new Error(
          `Negated statement at index ${analysis.index} cannot define new placeholder(s): ?${undefinedPhs.join(", ?")}`,
        );
      }
    }

    return analyses;
  }

  /**
   * Process multi-statement GEL queries using CTE-chain resolution.
   */
  private async processMultiStatementQuery(
    gellishStatements: GELAtom[],
    page: number,
    pageSize: number,
    filterOptions?: ExportFilterOptions,
  ): Promise<{ query: string; params: any }> {
    const params: any = {};
    const ctes: string[] = [];
    const fieldMap: Record<string, string> = {
      lh: "lh_object_uid",
      rel: "rel_type_uid",
      rh: "rh_object_uid",
    };

    const analyses = this.analyzeStatements(gellishStatements);

    // Find the last positive statement as the result statement
    let resultIdx = -1;
    for (let i = gellishStatements.length - 1; i >= 0; i--) {
      if (!analyses[i].negate) {
        resultIdx = i;
        break;
      }
    }
    if (resultIdx === -1) {
      throw new Error(
        "Multi-statement query must have at least one positive statement",
      );
    }

    // Track placeholder positions for resolveVariables compatibility
    for (const analysis of analyses) {
      if (analysis.negate) continue;
      for (const [num, pos] of analysis.definesPlaceholders) {
        this.placeholderPositions.push({ placeholderNum: num, position: pos });
      }
      for (const [num, pos] of analysis.referencesPlaceholders) {
        this.placeholderPositions.push({ placeholderNum: num, position: pos });
      }
    }

    // Phase 0: Generate descendant CTEs for positive concrete positions only
    for (let i = 0; i < gellishStatements.length; i++) {
      const analysis = analyses[i];
      if (analysis.negate) continue;
      for (const { position, uid, exact } of analysis.concretePositions) {
        const cteName = `${position}${i}`;
        ctes.push(this.generateDescendantsCTE(uid, cteName, exact));
      }
    }

    // Phase 1: Generate placeholder value CTEs from defining statements
    const placeholderCTENames = new Map<number, string>();
    const placeholderDefPositions = new Map<number, "lh" | "rel" | "rh">();

    for (const analysis of analyses) {
      if (analysis.negate) continue;
      if (analysis.definesPlaceholders.size === 0) continue;
      if (analysis.referencesPlaceholders.size > 0) continue;

      for (const [phNum, phPos] of analysis.definesPlaceholders) {
        const constraints: string[] = [];
        for (const { position } of analysis.concretePositions) {
          const descCTE = `${position}${analysis.index}_descendants`;
          constraints.push(
            `f.${fieldMap[position]} IN (SELECT uid FROM ${descCTE})`,
          );
        }

        const phField = fieldMap[phPos];
        const cteName = `ph_${phNum}`;
        const whereClause =
          constraints.length > 0 ? `WHERE ${constraints.join(" AND ")}` : "";

        ctes.push(`${cteName} AS (
      SELECT DISTINCT f.${phField} as uid
      FROM facts f
      ${whereClause}
    )`);

        placeholderCTENames.set(phNum, cteName);
        placeholderDefPositions.set(phNum, phPos);
      }
    }

    // Phase 2: Generate linking CTEs for intermediate statements
    let lastLinkedCTE: string | null = null;
    let lastLinkedColumns = new Map<number, string>();

    for (const analysis of analyses) {
      if (analysis.negate) continue;
      if (analysis.index === resultIdx) continue;
      if (analysis.referencesPlaceholders.size === 0) continue;

      const cteName = `linked_${analysis.index}`;
      const selectColumns: string[] = [];
      const newLinkedColumns = new Map<number, string>();
      const constraints: string[] = [];

      for (const { position } of analysis.concretePositions) {
        const descCTE = `${position}${analysis.index}_descendants`;
        constraints.push(
          `f.${fieldMap[position]} IN (SELECT uid FROM ${descCTE})`,
        );
      }

      for (const [phNum, phPos] of analysis.referencesPlaceholders) {
        const phField = fieldMap[phPos];
        if (lastLinkedCTE && lastLinkedColumns.has(phNum)) {
          constraints.push(
            `f.${phField} = prev.${lastLinkedColumns.get(phNum)}`,
          );
        } else if (placeholderCTENames.has(phNum)) {
          constraints.push(
            `f.${phField} IN (SELECT uid FROM ${placeholderCTENames.get(phNum)})`,
          );
        }
        const colAlias = `ph${phNum}_uid`;
        selectColumns.push(`f.${phField} as ${colAlias}`);
        newLinkedColumns.set(phNum, colAlias);
      }

      for (const [phNum, phPos] of analysis.definesPlaceholders) {
        const phField = fieldMap[phPos];
        const colAlias = `ph${phNum}_uid`;
        selectColumns.push(`f.${phField} as ${colAlias}`);
        newLinkedColumns.set(phNum, colAlias);
        placeholderDefPositions.set(phNum, phPos);
      }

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
        : "FROM facts f";
      const whereClause =
        constraints.length > 0
          ? `WHERE ${constraints.join("\n        AND ")}`
          : "";

      ctes.push(`${cteName} AS (
      SELECT DISTINCT ${selectColumns.join(", ")}
      ${fromClause}
      ${whereClause}
    )`);

      lastLinkedCTE = cteName;
      lastLinkedColumns = newLinkedColumns;
      for (const [phNum] of newLinkedColumns) {
        placeholderCTENames.set(phNum, cteName);
      }
    }

    // Phase 3: Generate final SELECT for the result statement (last positive statement)
    const resultAnalysis = analyses[resultIdx];
    const resultWhere: string[] = [];
    const varColumns: string[] = [];
    let resultJoin = "";

    if (filterOptions) {
      const { filterClauses, filterParams } =
        this.buildFilterClauses(filterOptions);
      resultWhere.push(...filterClauses);
      Object.assign(params, filterParams);
    }

    for (const { position } of resultAnalysis.concretePositions) {
      const descCTE = `${position}${resultIdx}_descendants`;
      resultWhere.push(
        `f.${fieldMap[position]} IN (SELECT uid FROM ${descCTE})`,
      );
    }

    const resultVarFromField = new Set<number>();
    const resultJoinConditions: string[] = [];

    for (const [phNum, phPos] of resultAnalysis.referencesPlaceholders) {
      const phField = fieldMap[phPos];
      if (lastLinkedCTE && lastLinkedColumns.has(phNum)) {
        resultJoinConditions.push(
          `f.${phField} = l.${lastLinkedColumns.get(phNum)}`,
        );
        varColumns.push(`f.${phField} as var_${phNum}`);
        resultVarFromField.add(phNum);
      } else if (placeholderCTENames.has(phNum)) {
        resultWhere.push(
          `f.${phField} IN (SELECT uid FROM ${placeholderCTENames.get(phNum)})`,
        );
        varColumns.push(`f.${phField} as var_${phNum}`);
        resultVarFromField.add(phNum);
      }
    }

    if (resultJoinConditions.length > 0) {
      resultJoin = `JOIN ${lastLinkedCTE} l ON ${resultJoinConditions.join(" AND ")}`;
    }

    for (const [phNum, phPos] of resultAnalysis.definesPlaceholders) {
      varColumns.push(`f.${fieldMap[phPos]} as var_${phNum}`);
      placeholderDefPositions.set(phNum, phPos);
    }

    if (lastLinkedCTE && resultJoinConditions.length > 0) {
      for (const [phNum, colAlias] of lastLinkedColumns) {
        if (
          !resultAnalysis.definesPlaceholders.has(phNum) &&
          !resultVarFromField.has(phNum)
        ) {
          varColumns.push(`l.${colAlias} as var_${phNum}`);
        }
      }
    }

    // Phase 3b: Inject NOT EXISTS for negated atoms
    // Build outer column map: placeholders defined by the result statement
    // map to their field in the outer `f` table for correlated subqueries
    const outerDefinesColumns = new Map<number, string>();
    for (const [phNum, phPos] of resultAnalysis.definesPlaceholders) {
      outerDefinesColumns.set(phNum, fieldMap[phPos]);
    }
    for (const [phNum, phPos] of resultAnalysis.referencesPlaceholders) {
      if (!outerDefinesColumns.has(phNum)) {
        outerDefinesColumns.set(phNum, fieldMap[phPos]);
      }
    }

    for (const analysis of analyses) {
      if (!analysis.negate) continue;
      const { notExistsClause, notExistsCTEs } = this.generateNegatedPattern(
        gellishStatements[analysis.index],
        analysis.index,
        placeholderCTENames,
        lastLinkedCTE,
        lastLinkedColumns,
        outerDefinesColumns,
      );
      ctes.push(...notExistsCTEs);
      resultWhere.push(notExistsClause);
    }

    const ctePart =
      ctes.length > 0 ? `WITH RECURSIVE\n  ${ctes.join(",\n  ")}\n` : "";
    const whereClausePart =
      resultWhere.length > 0 ? `WHERE ${resultWhere.join(" AND ")}` : "";
    const varColumnsPart =
      varColumns.length > 0 ? ", " + varColumns.join(", ") : "";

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

    this.logger.debug("Generated Multi-Statement SQL Query:\n" + query);
    this.logger.debug("Query Params:", params);

    return { query, params };
  }

  /**
   * Generate NOT EXISTS subquery for a negated atom.
   * Concrete positions get descendant CTE expansion; variable positions
   * correlate against resolved placeholder CTEs or outer query fields.
   */
  private generateNegatedPattern(
    atom: GELAtom,
    index: number,
    resolvedPlaceholders?: Map<number, string>,
    lastLinkedCTE?: string | null,
    lastLinkedColumns?: Map<number, string>,
    outerDefinesColumns?: Map<number, string>,
  ): { notExistsClause: string; notExistsCTEs: string[] } {
    const ctes: string[] = [];
    const innerWhere: string[] = [];
    const prefix = `neg${index}`;
    const fieldMap: Record<string, string> = {
      lh: "lh_object_uid",
      rel: "rel_type_uid",
      rh: "rh_object_uid",
    };

    for (const posKey of ["lh", "rel", "rh"] as const) {
      const pos = atom[posKey] as Position;
      if (isEntityRef(pos)) {
        const cteName = `${prefix}_${posKey}_descendants`;
        ctes.push(
          this.generateDescendantsCTE(
            pos.uid,
            `${prefix}_${posKey}`,
            pos.matchMode === "exact",
          ),
        );
        innerWhere.push(
          `nf.${fieldMap[posKey]} IN (SELECT uid FROM ${cteName})`,
        );
      } else if (isVariableRef(pos) && !pos.anonymous) {
        if (lastLinkedCTE && lastLinkedColumns?.has(pos.id)) {
          innerWhere.push(
            `nf.${fieldMap[posKey]} = l.${lastLinkedColumns.get(pos.id)}`,
          );
        } else if (outerDefinesColumns?.has(pos.id)) {
          innerWhere.push(
            `nf.${fieldMap[posKey]} = f.${outerDefinesColumns.get(pos.id)}`,
          );
        } else if (resolvedPlaceholders?.has(pos.id)) {
          innerWhere.push(
            `nf.${fieldMap[posKey]} IN (SELECT uid FROM ${resolvedPlaceholders.get(pos.id)})`,
          );
        } else {
          innerWhere.push(`nf.${fieldMap[posKey]} = f.${fieldMap[posKey]}`);
        }
      }
    }

    const whereClause =
      innerWhere.length > 0 ? `WHERE ${innerWhere.join(" AND ")}` : "";

    return {
      notExistsClause: `NOT EXISTS (SELECT 1 FROM facts nf ${whereClause})`,
      notExistsCTEs: ctes,
    };
  }

  /**
   * Generate SQL pattern for a single GEL statement.
   * Uses Position.kind checks instead of UID range hacks.
   */
  private generateSQLPattern(
    statement: GELAtom,
    index: number,
    isMultiStatement: boolean = false,
  ): { stmtParams: any; whereClause: string; cteQueries: string[] } {
    const stmtParams: any = {};
    const whereClauses: string[] = [];
    const cteQueries: string[] = [];
    let createdNewPlaceholder = false;

    const positionKeys: ("lh" | "rel" | "rh")[] = ["lh", "rel", "rh"];
    const fieldMap: Record<string, string> = {
      lh: "lh_object_uid",
      rel: "rel_type_uid",
      rh: "rh_object_uid",
    };

    // PASS 1: Generate CTEs for concrete (entity) positions
    const concreteConstraints: string[] = [];

    for (const posKey of positionKeys) {
      const pos = statement[posKey] as Position;

      if (isEntityRef(pos)) {
        const cteName = `${posKey}${index}_descendants`;
        const cte = this.generateDescendantsCTE(
          pos.uid,
          `${posKey}${index}`,
          pos.matchMode === "exact",
        );
        cteQueries.push(cte);
        concreteConstraints.push(
          `f.${fieldMap[posKey]} IN (SELECT uid FROM ${cteName})`,
        );
      } else if (isLiteral(pos)) {
        throw new Error(
          "String literals are parsed but not yet executable in SQL planning",
        );
      }
      // VariableRef positions handled in PASS 2
    }

    // PASS 2: Handle variable positions
    for (const posKey of positionKeys) {
      const pos = statement[posKey] as Position;

      if (!isVariableRef(pos)) continue;

      const variableId = pos.id;
      if (pos.anonymous) {
        continue;
      }

      this.placeholderPositions.push({
        placeholderNum: variableId,
        position: posKey,
      });

      if (this.placeholderCTEs.has(variableId)) {
        // Reference existing placeholder
        const placeholderCTE = this.placeholderCTEs.get(variableId)!;
        whereClauses.push(
          `f.${fieldMap[posKey]} IN (SELECT uid FROM ${placeholderCTE.varName})`,
        );
      } else {
        // First occurrence of numbered variable: create CTE to capture values
        const cteStr = this.generatePlaceholderCTE(
          variableId,
          posKey,
          concreteConstraints,
        );
        cteQueries.push(cteStr);
        this.placeholderCTEs.set(variableId, {
          varName: `placeholder_${variableId}`,
          query: cteStr,
          dependencies: [index],
        });
        createdNewPlaceholder = true;
      }
    }

    // In multi-statement queries, binding-only statements don't add
    // concrete constraints to main WHERE — already captured in placeholder CTE
    const isBindingOnly =
      isMultiStatement && createdNewPlaceholder && whereClauses.length === 0;
    const finalConstraints = isBindingOnly
      ? []
      : [...concreteConstraints, ...whereClauses];
    const whereClause =
      finalConstraints.length > 0 ? `(${finalConstraints.join(" AND ")})` : "";

    return { stmtParams, whereClause, cteQueries };
  }

  /**
   * Build export filter clauses for SQL WHERE conditions
   */
  private buildFilterClauses(
    filterOptions: ExportFilterOptions,
    alias: string = "f",
  ): {
    filterClauses: string[];
    filterParams: any;
  } {
    const filterClauses: string[] = [];
    const filterParams: any = {};

    if (filterOptions.collections && filterOptions.collections.length > 0) {
      filterClauses.push(
        `(${alias}.collection_uid = ANY($collections) OR ${alias}.collection_uid IS NULL)`,
      );
      filterParams.collections = filterOptions.collections;
    }

    // The export's date range is "recorded between": when Relica recorded
    // the fact, created_at (Gellish column 22), as the export's count does.
    // effective_from is a start of validity, and text, which Postgres can't
    // compare with a date (#1451).
    if (filterOptions.dateRange?.start) {
      filterClauses.push(`${alias}.created_at >= $startDate::date`);
      filterParams.startDate = filterOptions.dateRange.start.split("T")[0];
    }

    if (filterOptions.dateRange?.end) {
      // The end day is included.
      filterClauses.push(`${alias}.created_at < $endDate::date + 1`);
      filterParams.endDate = filterOptions.dateRange.end.split("T")[0];
    }

    if (filterOptions.search) {
      const { field, term, mode = "contains" } = filterOptions.search;
      const escapedTerm = term.replace(/[%_]/g, "\\$&");

      let pattern: string;
      switch (mode) {
        case "prefix":
          pattern = `${escapedTerm}%`;
          break;
        case "fuzzy":
          pattern = "%" + escapedTerm.split("").join("%") + "%";
          break;
        case "contains":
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
   * Build variable columns for SELECT clause based on tracked placeholder positions
   */
  private buildVariableColumns(): string {
    if (this.placeholderPositions.length === 0) {
      return "";
    }

    const fieldMap = {
      lh: "lh_object_uid",
      rel: "rel_type_uid",
      rh: "rh_object_uid",
    };

    const placeholderMap = new Map<number, string>();

    for (const pos of this.placeholderPositions) {
      const field = fieldMap[pos.position];
      placeholderMap.set(
        pos.placeholderNum,
        `f.${field} as var_${pos.placeholderNum}`,
      );
    }

    const columns = Array.from(placeholderMap.values());
    return columns.length > 0 ? ", " + columns.join(", ") : "";
  }

  /**
   * Generate a placeholder CTE that captures results from a statement
   */
  private generatePlaceholderCTE(
    placeholderNum: number,
    position: "lh" | "rel" | "rh",
    existingConstraints: string[],
  ): string {
    const varName = `placeholder_${placeholderNum}`;
    const fieldMap = {
      lh: "lh_object_uid",
      rel: "rel_type_uid",
      rh: "rh_object_uid",
    };
    const field = fieldMap[position];

    const constraints = [...existingConstraints];
    const whereClause =
      constraints.length > 0 ? `WHERE ${constraints.join(" AND ")}` : "";

    return `${varName} AS (
      SELECT DISTINCT f.${field} as uid
      FROM facts f
      ${whereClause}
    )`;
  }

  /**
   * Generate recursive CTE for finding all descendants of a type
   */
  private generateDescendantsCTE(
    uid: Uid,
    paramName: string,
    exact = false,
  ): string {
    // Exact match (#891, `=UID` syntax): a single-row CTE under the SAME
    // `_descendants` name, so every downstream `IN (SELECT uid FROM ...)`
    // reference works unchanged — no cone, this UID only.
    if (exact) {
      return `${paramName}_descendants AS (
      SELECT ${sqlUid(uid)} COLLATE "C" as uid
    )`;
    }
    // The seed of a recursive query carries the UID columns' collation ("C",
    // #29): a bare literal has the database default and Postgres refuses the mix.
    return `${paramName}_descendants AS (
      SELECT ${sqlUid(uid)} COLLATE "C" as uid
      UNION ALL
      SELECT f.lh_object_uid
      FROM facts f
      INNER JOIN ${paramName}_descendants d ON f.rh_object_uid = d.uid
      WHERE f.rel_type_uid = '1146'
        AND f.lh_object_uid != d.uid
    )`;
  }

  /**
   * Generate recursive CTE for finding all ancestors (lineage)
   */
  private generateLineageCTE(uid: Uid, varName: string): string {
    return `
      ${varName}_lineage AS (
        SELECT
          f.lh_object_uid,
          f.rh_object_uid as ancestor_uid,
          1 as depth,
          ARRAY[f.fact_uid] as path
        FROM facts f
        WHERE f.lh_object_uid = ${sqlUid(uid)}
          AND f.rel_type_uid = '1146'

        UNION ALL

        SELECT
          f.lh_object_uid,
          f.rh_object_uid,
          l.depth + 1,
          l.path || f.fact_uid
        FROM facts f
        INNER JOIN ${varName}_lineage l ON f.lh_object_uid = l.ancestor_uid
        WHERE f.rel_type_uid = '1146'
          AND NOT f.fact_uid = ANY(l.path)
          AND l.depth < 50
      )
    `;
  }

  /**
   * Generate recursive CTE for finding all descendants (subtype cone)
   */
  private generateConeCTE(
    uid: Uid,
    varName: string,
    levels?: { min?: number; max?: number },
  ): string {
    const depthConstraint = levels
      ? `AND d.depth BETWEEN ${levels.min || 1} AND ${levels.max || 50}`
      : "";

    return `
      ${varName}_cone AS (
        SELECT
          f.lh_object_uid as descendant_uid,
          1 as depth
        FROM facts f
        WHERE f.rh_object_uid = ${sqlUid(uid)}
          AND f.rel_type_uid = '1146'

        UNION ALL

        SELECT
          f.lh_object_uid,
          c.depth + 1
        FROM facts f
        INNER JOIN ${varName}_cone c ON f.rh_object_uid = c.descendant_uid
        WHERE f.rel_type_uid = '1146'
          AND c.depth < 50
          ${depthConstraint}
      )
    `;
  }

  /**
   * Build a SQL query using only filter options (no GEL query)
   */
  buildFilterOnlyQuery(
    filterOptions?: ExportFilterOptions,
    page: number = 1,
    pageSize: number = 20,
  ): { query: string; params: any } {
    const params: any = {};

    let whereClause = "";
    if (filterOptions) {
      const { filterClauses, filterParams } =
        this.buildFilterClauses(filterOptions);
      if (filterClauses.length > 0) {
        whereClause = `WHERE ${filterClauses.join(" AND ")}`;
      }
      Object.assign(params, filterParams);
    }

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
