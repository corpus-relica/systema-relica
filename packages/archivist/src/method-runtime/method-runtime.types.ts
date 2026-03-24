import { type ParamDef } from '@relica/websocket-contracts';
import { FactService } from '../fact/fact.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { CacheService } from '../cache/cache.service';

/**
 * Execution context provided to every method implementation.
 * Gives access to Archivist's core services and the invocation parameters.
 */
export interface MethodContext {
  factService: FactService;
  gellishBaseService: GellishBaseService;
  cacheService: CacheService;
  entityUid: number;
  kindUid: number;
  visibleCollections: number[];
  defaultCollectionId?: number | null;
  collectionUid?: number | null;
  params: Record<string, unknown>;
}

/**
 * Result returned by a method execution.
 * Matches the MethodInvokeResponse.data shape from websocket-contracts.
 */
export interface MethodResult {
  createdFacts?: number[];
  deletedFacts?: number[];
  entityUid?: number;
  [key: string]: unknown;
}

/**
 * A method definition registered in the runtime.
 * The `definition` field contains a DSL string that the interpreter executes.
 */
export interface MethodDefinition {
  name: string;
  kindUid: number;
  params: ParamDef[];
  description?: string;
  definition: string;
}

// --- DSL Intermediate Representation ---

/** A let binding: reference to existing entity, new entity, or find-or-create. */
export type DSLBinding =
  | { type: 'ref'; name: string; uidVar: string; nameVar: string; optional?: boolean }
  | { type: 'new'; name: string; nameExpr: string; tempUid: number }
  | { type: 'findOrNew'; name: string; nameExpr: string; classifyRelUid: number; classifyVar: string; tempUid: number };

/** A fact step: LH > REL > RH with optional bracket metadata. */
export interface DSLStep {
  lhRef: string;
  relUid: number;
  rhRef: string;
  metadata: Record<string, string>; // e.g., { uom: '$uomRef' }
}

/** Parsed DSL output. */
export interface ParsedMethodDSL {
  bindings: DSLBinding[];
  steps: DSLStep[];
}
