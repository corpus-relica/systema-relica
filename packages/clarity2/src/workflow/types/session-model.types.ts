/**
 * Internal runtime interfaces for the SCION.core + DraftModel write-path.
 *
 * These types are INTERNAL to clarity2. They define the contracts between
 * the four runtime components so that each can be implemented and tested
 * in isolation. The public wire contract lives in @relica/types (write-path.ts)
 * and @relica/websocket-contracts (session-events.ts).
 *
 * @see WRITE_PATH_SEMANTICS.md for behavioural semantics
 */

import type {
  EntityRef,
  DraftEntity,
  DraftFact,
  OptionRef,
  ValidationIssue,
  StepSpec,
  StepViewModel,
} from '@relica/types';
import type { SessionEvent } from '@relica/websocket-contracts';
import type { Fact } from '@relica/types';

// ---------------------------------------------------------------------------
// ProcedureFrame — internal runtime frame (NOT on the wire)
// ---------------------------------------------------------------------------

/**
 * A frame on the procedure execution stack.
 *
 * Unlike the public `FrameSummary`, this type includes full runtime state:
 * field values, parent-return ancestry, and per-frame validation issues.
 *
 * Frame invalidation semantics:
 *   When a user navigates BACK past a field whose value was produced by a
 *   child procedure (PUSH_CHILD → RETURN), the child frame is invalidated:
 *   its DraftEntities and DraftFacts are removed from DraftModelSession,
 *   and the parent field value is cleared. This ensures draft consistency.
 *
 * Child return semantics:
 *   When a child procedure reaches its terminal step and commits, a RETURN
 *   event carries `returnValue` back to the parent. The parent frame receives
 *   this value in the field identified by the original PushChildEvent.fieldId.
 *   If the child is discarded (BACK past first child step), no value is
 *   injected and no child draft facts are retained.
 */
/**
 * A field value with optional provenance tracking.
 *
 * When a child procedure returns a value into a parent field (PUSH_CHILD
 * → RETURN), `producedByFrameIds` records the direct child frame plus any
 * descendant child frames that contributed to the returned value.
 * This is essential for frame invalidation: if the user navigates BACK
 * past this field or overwrites it, the runtime invalidates that entire
 * descendant subtree.
 *
 * For values set directly by the user (SET_FIELD), `producedByFrameIds`
 * is undefined.
 */
export interface FieldValue {
  value: EntityRef | string | null;
  /**
   * Frame IDs whose draft output must be invalidated if this value is
   * overwritten or backed past.
   *
   * Includes the direct child frame that produced the value plus any
   * descendant child frames that returned into it before it was injected
   * into the parent.
   */
  producedByFrameIds?: string[];
}

export interface ProcedureFrame {
  frameId: string;
  procedureId: string;
  currentStepId: string;
  /** Accumulated field values with provenance tracking */
  fieldValues: Record<string, FieldValue>;
  validationIssues: ValidationIssue[];
  /**
   * Present when this frame was spawned to fill a parent field.
   * Used by RETURN to know where to inject the child's result.
   */
  parentReturn?: {
    parentFrameId: string;
    returnTargetFieldId: string;
  };
  /**
   * The entity this frame is defining or editing.
   *
   * Set on root frames by `ModellingRuntime.init()` from initialContext,
   * and on child frames by the PUSH_CHILD handler from seedContext.
   * Used by StepContextResolver to scope semantic queries (e.g. "find
   * supertypes of *this* entity").
   */
  subject?: EntityRef;
  /**
   * Context passed from the parent when this frame was invoked as a child.
   *
   * `parentSubject` is the parent frame's subject — needed for scoped
   * semantic queries in child procedures (e.g. finding discriminating
   * conceptual aspects for the parent's supertype axes).
   */
  invocation?: {
    /** Which parent field triggered this child procedure */
    invokedFromFieldId?: string;
    /** The parent frame's subject entity */
    parentSubject?: EntityRef;
  };
}

// ---------------------------------------------------------------------------
// DraftModelSession
// ---------------------------------------------------------------------------

/**
 * Mutable in-memory subgraph for a single modelling session.
 *
 * Owns temp UID allocation, draft entities, draft facts, and frame-based
 * provenance. Supports invalidation when child work is discarded.
 *
 * Implemented by #551.
 */
export interface DraftModelSession {
  readonly sessionId: string;
  readonly draftEntities: DraftEntity[];
  readonly draftFacts: DraftFact[];

  /** Allocate a new session-scoped temp UID */
  allocateUid(): number;

  /** Add a draft entity */
  addEntity(entity: DraftEntity): void;

  /** Add draft facts */
  addFacts(facts: DraftFact[]): void;

  /**
   * Remove draft entities and facts created by the given frames, preserving
   * any connected draft subgraph still referenced elsewhere in the live
   * session state or by facts outside the invalidated frames.
   */
  invalidateFrames(
    frameIds: string[],
    preservedDraftUids?: Set<number>,
  ): Set<number>;

  /** Remove draft facts/entities for specific steps within a frame */
  invalidateSteps(
    frameId: string,
    stepIds: string[],
    preservedDraftUids?: Set<number>,
  ): void;

  /** Read all draft facts where lh_object_uid or rh_object_uid matches */
  getFactsBySubject(uid: number): DraftFact[];

  /**
   * Validate the draft subgraph for structural integrity before persist.
   * Returns an empty array if no issues are found.
   */
  validate(): ValidationIssue[];

  /** Reset the entire session (clear all drafts) */
  reset(): void;
}

// ---------------------------------------------------------------------------
// QueryScope
// ---------------------------------------------------------------------------

/**
 * Bundles the frame and draft context needed by semantic query methods.
 */
export interface QueryScope {
  frame: ProcedureFrame;
  draft: DraftModelSession;
}

// ---------------------------------------------------------------------------
// SemanticQueryService
// ---------------------------------------------------------------------------

/**
 * Provides merged KG + draft lookups for field candidate resolution.
 *
 * When resolving candidates for a field, the query service:
 *   1. Runs the GEL query against the knowledge graph
 *   2. Queries the DraftModelSession for matching draft entities/facts
 *   3. Merges both result sets with provenance (source: 'kg' | 'draft')
 *
 * Draft entities use negative temp UIDs (from DraftModelSession.allocateUid)
 * so they never collide with positive KG UIDs — no dedup logic needed.
 *
 * The generic `queryCandidates` is the fallback used by StepContextResolver
 * for standard `knowledge-graph` field sources. The purpose-specific methods
 * encode semantic intent for multi-hop queries used by the DNKPO flow and
 * external callers (adapter #555, tests).
 */
export interface SemanticQueryService {
  /**
   * Generic fallback: run a GEL query against KG, merge with draft
   * entities matching the same semantic type.
   */
  queryCandidates(
    gelQuery: string,
    matchVar: number,
    session: DraftModelSession,
  ): Promise<OptionRef[]>;

  /**
   * Find direct supertypes of a subject (1146 facts).
   * Merges draft + KG.
   */
  directSupertypes(
    subject: EntityRef,
    scope: QueryScope,
  ): Promise<OptionRef[]>;

  /**
   * Find discriminating conceptual aspects for a subject (5652 facts).
   * Checks draft first, then KG.
   */
  discriminatingConceptualAspects(
    subject: EntityRef,
    scope: QueryScope,
  ): Promise<OptionRef[]>;

  /**
   * Find qualitative aspects that qualify any of the subject's supertype's
   * discriminating conceptual aspects. Multi-hop query:
   *   subject → 1146 → supertype → 5652 → conceptual aspects → 1726 → qualitative aspects
   * All hops merge draft + KG.
   */
  qualifyingAspectsForSupertypeAxes(
    subject: EntityRef,
    scope: QueryScope,
  ): Promise<OptionRef[]>;

  /**
   * Find conceptual aspects eligible for 1726 qualification by a new
   * qualitative aspect being defined in a child procedure.
   * Uses frame.invocation.parentSubject to find the parent's supertype axes.
   */
  candidateConceptualAspectsForNewQualification(
    frame: ProcedureFrame,
    scope: QueryScope,
  ): Promise<OptionRef[]>;
}

// ---------------------------------------------------------------------------
// StepContextResolver
// ---------------------------------------------------------------------------

/**
 * Resolves the current procedure state into a StepViewModel.
 *
 * Receives the full frame stack (not just the active frame) because
 * StepViewModel.stack requires FrameSummary entries for all ancestor
 * frames, not only the active one.
 *
 * For each field in the current step:
 *   1. Reads the current value from the active frame's fieldValues
 *   2. Calls SemanticQueryService for candidates (if source requires it)
 *   3. Collects validation issues
 *   4. Produces a ResolvedField
 *
 * The resulting StepViewModel is the complete render-ready state sent
 * to the frontend.
 *
 * Implemented by #554.
 */
export interface StepContextResolver {
  resolve(
    frameStack: ProcedureFrame[],
    step: StepSpec,
    session: DraftModelSession,
    queryService: SemanticQueryService,
  ): Promise<StepViewModel>;
}

// ---------------------------------------------------------------------------
// ModellingRuntime (SCION.core wrapper)
// ---------------------------------------------------------------------------

/**
 * The procedure topology engine that owns state machine transitions.
 *
 * Accepts SessionEvents, manages the frame stack, delegates side effects
 * to DraftModelSession, and returns the new StepViewModel via
 * StepContextResolver.
 *
 * Implemented by #552.
 */
export interface ModellingRuntime {
  /**
   * Initialise a new session for the given procedure.
   */
  init(
    procedureId: string,
    initialContext?: Record<string, EntityRef | string>,
  ): Promise<{ sessionId: string; viewModel: StepViewModel }>;

  /**
   * Apply a session event and return the resulting StepViewModel.
   * Throws if the session does not exist or the event is invalid
   * for the current state.
   */
  apply(sessionId: string, event: SessionEvent): Promise<StepViewModel>;

  /**
   * Return the current draft facts without mutating session state.
   * Used by the gateway adapter to persist facts before finalizing commit.
   */
  getDraftFacts(sessionId: string): Promise<Fact[]>;

  /**
   * Validate the session's draft subgraph for structural integrity.
   * Returns an empty array if no issues are found.
   */
  validateSession(sessionId: string): ValidationIssue[];

  /**
   * Commit the draft subgraph to the knowledge graph.
   * Returns persisted facts. Cleans up the session on success.
   */
  commit(
    sessionId: string,
    collectionUid: number,
    collectionName: string,
  ): Promise<Fact[]>;

  /** Discard the session without persisting. */
  abort(sessionId: string): void;
}
