/**
 * Write-path contracts for the SCION.core + DraftModel architecture.
 *
 * These types define the shared contract between the backend session runtime
 * (clarity2) and the frontend (viewfinder). They are transport-agnostic —
 * the adapter layer (REST vs WebSocket) is decided elsewhere.
 *
 * @see packages/clarity2/src/workflow/WRITE_PATH_SEMANTICS.md
 * @see packages/clarity2/src/workflow/types/session-model.types.ts (internal runtime types)
 */

// ---------------------------------------------------------------------------
// Core domain primitives
// ---------------------------------------------------------------------------

/**
 * Lightweight reference to any entity in the KG or draft subgraph.
 *
 * `isDraft` is the contract-level discriminator. The numeric UID allocation
 * strategy (sign convention, ranges, UUIDs) is an implementation detail of
 * DraftModelSession and is NOT specified here.
 */
export interface EntityRef {
  uid: number;
  name: string;
  isDraft: boolean;
}

/**
 * An entity authored in the current session that has not yet been committed
 * to the knowledge graph.
 */
export interface DraftEntity {
  uid: number;
  name: string;
  /** rel_type_uid of the classifying fact (e.g. 1146 = is-a-specialization-of) */
  classificationRelUid: number;
  supertypeUid: number;
  collectionUid?: number;
  /** Frame that created this entity — used for invalidation on discard */
  createdByFrameId: string;
}

/**
 * A fact authored in the current session.
 *
 * Mirrors the shape of a persisted `Fact` but uses a stable client-assigned
 * `draftId` instead of a server-assigned `fact_uid`.
 */
export interface DraftFact {
  draftId: string;
  lh_object_uid: number;
  lh_object_name: string;
  rel_type_uid: number;
  rel_type_name: string;
  rh_object_uid: number;
  rh_object_name: string;
  partial_definition?: string;
  collection_uid?: number;
  collection_name?: string;
  /** Frame that created this fact — used for invalidation on discard */
  createdByFrameId: string;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type ValidationSeverity = 'error' | 'warning' | 'info';

/**
 * A validation issue attached to a field or to the overall frame.
 *
 * `fieldId` being undefined indicates a frame-level issue.
 */
export interface ValidationIssue {
  severity: ValidationSeverity;
  fieldId?: string;
  code: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Step and field specifications
// ---------------------------------------------------------------------------

/**
 * How to populate candidates for a field.
 *
 * - `context`: value already available in the current frame context
 * - `knowledge-graph`: run a GEL query against the KG (+ draft overlay)
 * - `draft`: candidates come from the current DraftModelSession only
 * - `child-procedure`: value produced by invoking a child procedure
 */
export type FieldSourceSpec =
  | { kind: 'context' }
  | {
      kind: 'knowledge-graph';
      gelQuery: string;
      matchVar: number;
      /**
       * Auto-populate companion fields from the matched fact when the user
       * selects a candidate. Maps target fieldId → which part of the fact to
       * extract ('lh_object' or 'rh_object').
       */
      captureFields?: Record<string, 'lh_object' | 'rh_object'>;
    }
  | { kind: 'draft' }
  | {
      kind: 'child-procedure';
      procedureId: string;
      returnField: string;
      /** Pre-seed child frame fields from ancestor frame values */
      seedFields?: Record<string, { source: 'ancestor'; fieldId: string }>;
    };

/**
 * Static definition of a single input field within a step.
 *
 * A field may have multiple sources — e.g. a "distinguishing qualitative
 * aspect" field combines KG lookup (select existing) with child-procedure
 * (define new inline). The runtime tries sources in order and merges
 * candidates from all applicable sources.
 */
export interface FieldSpec {
  id: string;
  label: string;
  required: boolean;
  sources: FieldSourceSpec[];
}

/**
 * A step in a procedure definition.
 */
export interface StepSpec {
  id: string;
  label: string;
  description: string;
  fields: FieldSpec[];
  /** GEL `create` patterns to emit as DraftFacts when the step is committed */
  createPatterns: string[];
  /**
   * Fields whose values are computed from other fields/subject before
   * pattern evaluation. Template syntax: `{fieldId}` or `{subject}`.
   * E.g. `{ 'possessed-aspect': { template: '{conceptual-aspect} of {subject}' } }`
   */
  derivedFields?: Record<string, { template: string }>;
  terminal?: boolean;
  skippable?: boolean;
}

// ---------------------------------------------------------------------------
// Candidate with provenance
// ---------------------------------------------------------------------------

/**
 * An entity candidate with provenance tracking.
 *
 * Extends EntityRef with information about where this candidate came from
 * (knowledge graph vs current draft session) and optional explanatory context.
 * The frontend uses `source` to visually distinguish established knowledge
 * from entities authored in the current session.
 */
export interface OptionRef extends EntityRef {
  /** Whether this candidate comes from the knowledge graph or the current draft */
  source: 'kg' | 'draft';
  /** Human-readable explanation for why this option appeared */
  rationale?: string;
  /** Entities this option was derived from (e.g. which supertype axis) */
  derivedFrom?: EntityRef[];
}

// ---------------------------------------------------------------------------
// Wire-safe view model (sent to frontend)
// ---------------------------------------------------------------------------

/**
 * Slim, serialisable summary of a frame on the procedure execution stack.
 *
 * This is the public wire-safe representation. The full `ProcedureFrame`
 * (with fieldValues, parentReturn ancestry, validation state) is internal
 * to the clarity2 runtime — see session-model.types.ts.
 */
export interface FrameSummary {
  frameId: string;
  procedureId: string;
  currentStepId: string;
  label: string;
}

/**
 * The resolved, render-ready representation of a single field in a step.
 */
export interface ResolvedField {
  spec: FieldSpec;
  currentValue: EntityRef | string | null;
  candidates: OptionRef[];
  validationIssues: ValidationIssue[];
  isLoading: boolean;
}

/**
 * The full view-model for a step, sent to the frontend as a response
 * to any session event that changes visible state.
 */
export interface StepViewModel {
  sessionId: string;
  /** Execution stack, outermost (root) first, innermost (active) last */
  stack: FrameSummary[];
  activeFrame: FrameSummary;
  currentStep: StepSpec;
  resolvedFields: ResolvedField[];
  isTerminalStep: boolean;
  /** True when active frame is on its first step AND is the root frame */
  isFirstStepOfRoot: boolean;
  draftFacts: DraftFact[];
  draftEntities: DraftEntity[];
  validationIssues: ValidationIssue[];
  status: 'in-progress' | 'pending-commit' | 'committed' | 'error';
}
