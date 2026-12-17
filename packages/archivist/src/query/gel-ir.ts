import { Uid } from "@relica/types";
/**
 * GEL Intermediate Representation (IR) types.
 *
 * These types represent the output of the GEL parser before SQL planning.
 * They preserve the semantic identity of each position (entity, variable,
 * or literal) so the planner can dispatch on kind rather than fragile
 * UID-range hacks.
 *
 * Local to archivist — not exported via @relica/types until semantics stabilize.
 */

// ---------------------------------------------------------------------------
// Position types — what can appear in lh / rel / rh of a GEL statement
// ---------------------------------------------------------------------------

export interface EntityRef {
  kind: "entity";
  uid: Uid;
  name?: string;
  /**
   * How the SQL planner matches this entity (#891):
   *   - absent / 'descendants' — descendant-cone CTE expansion (the default;
   *     a concrete UID also matches its 1146 subtypes)
   *   - 'exact' — produced by the `=UID` prefix; matches this UID only, no
   *     cone. Essential for WRITE paths (a deprecate over an expanded query
   *     deletes data the author never named — the #890 reanchorPoint bug).
   *   - 'ancestors' — reserved, not yet produced by the grammar.
   */
  matchMode?: "exact" | "descendants" | "ancestors";
  role?: { uid: Uid | null; name: string };
}

export interface VariableRef {
  kind: "variable";
  /**
   * The placeholder's number, never a UID: the explicit N from `?N`, or an
   * internal negative number for an anonymous `?`.
   */
  id: number;
  /** True for anonymous `?` placeholders (no explicit number). */
  anonymous: boolean;
  /** Optional display label from `?N.label` syntax. */
  label?: string;
}

export interface Literal {
  kind: "literal";
  value: string;
  type?: "string" | "number" | "date";
}

export type Position = EntityRef | VariableRef | Literal;

// ---------------------------------------------------------------------------
// GELAtom — a single parsed GEL statement (triple)
// ---------------------------------------------------------------------------

export interface GELAtom {
  lh: Position;
  rel: Position;
  rh: Position;
  intention: "assertion" | "question";
  negate?: boolean;
  /** Metadata from @key=value lines preceding this statement. */
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// GELIRResult — tree wrapper mirroring the parser's OR/block structure
// ---------------------------------------------------------------------------

export interface GELIRResult {
  type: "facts" | "or_blocks" | "or_statements";
  content: GELAtom[] | GELIRResult[];
}

// ---------------------------------------------------------------------------
// Type guards
// ---------------------------------------------------------------------------

export function isEntityRef(pos: Position): pos is EntityRef {
  return pos.kind === "entity";
}

export function isVariableRef(pos: Position): pos is VariableRef {
  return pos.kind === "variable";
}

export function isLiteral(pos: Position): pos is Literal {
  return pos.kind === "literal";
}

export function isFactsIRResult(
  result: GELIRResult,
): result is GELIRResult & { type: "facts"; content: GELAtom[] } {
  return result.type === "facts";
}

export function isOrBlocksIRResult(
  result: GELIRResult,
): result is GELIRResult & { type: "or_blocks"; content: GELIRResult[] } {
  return result.type === "or_blocks";
}

export function isOrStatementsIRResult(
  result: GELIRResult,
): result is GELIRResult & { type: "or_statements"; content: GELIRResult[] } {
  return result.type === "or_statements";
}
