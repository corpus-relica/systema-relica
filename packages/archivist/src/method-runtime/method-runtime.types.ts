import { type ParamDef } from '@relica/websocket-contracts';
import { FactService } from '../fact/fact.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { CacheService } from '../cache/cache.service';
import { ConceptService } from '../concept/concept.service';
import { GraphServicePg } from '../graph/graph.service.pg';

/**
 * Execution context provided to every method implementation.
 * Gives access to Archivist's core services and the invocation parameters.
 */
export interface MethodContext {
  factService: FactService;
  gellishBaseService: GellishBaseService;
  cacheService: CacheService;
  conceptService: ConceptService;
  graphService: GraphServicePg;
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

/** A let binding: reference to existing entity, new entity, find-or-create, or query. */
export type DSLBinding =
  | { type: 'ref'; name: string; uidVar: string; nameVar: string; optional?: boolean }
  | { type: 'new'; name: string; nameExpr: string; tempUid: number }
  | { type: 'findOrNew'; name: string; nameExpr: string; classifyRelUid: number; classifyVar: string; tempUid: number }
  | DSLQueryBinding;

/** A fact step: LH > REL > RH with optional bracket metadata. */
export interface DSLFactStep {
  type: 'fact';
  lhRef: string;
  relUid: number;
  rhRef: string;
  metadata: Record<string, string>; // e.g., { uom: '$uomRef' }
}

/** A deprecate step: delete a fact by its UID reference. */
export interface DSLDeprecateStep {
  type: 'deprecate';
  factRef: string; // e.g., '$factUid'
}

/** A delete step: delete an entity and all its facts by UID reference. */
export interface DSLDeleteStep {
  type: 'delete';
  entityRef: string; // e.g., '$entityUid'
}

/** A guard step: conditional gate that skips remaining steps when condition is false. */
export interface DSLGuardStep {
  type: 'guard';
  condition: GuardCondition;
}

/** Guard condition: currently only 'exists' (ref is defined and truthy). */
export type GuardCondition = { kind: 'exists'; ref: string };

/** A query binding: graph pattern match that binds an array of results. */
export interface DSLQueryBinding {
  type: 'query';
  name: string;
  pattern: {
    lh: string;   // '$varName' or '*' (wildcard)
    relUid: number;
    rh: string;   // '$varName' or '*' (wildcard)
  };
}

/** A single result item from a query binding. */
export interface QueryResultItem {
  uid: number;
  name: string;
  factUid: number;
}

/** Union of all executable DSL step types, ordered by definition line. */
export type DSLExecutableStep = DSLFactStep | DSLDeprecateStep | DSLDeleteStep | DSLGuardStep;

/**
 * @deprecated Use DSLFactStep instead. Kept for backward compatibility.
 */
export type DSLStep = Omit<DSLFactStep, 'type'>;

/** Parsed DSL output. */
export interface ParsedMethodDSL {
  bindings: DSLBinding[];
  steps: DSLExecutableStep[];
}
