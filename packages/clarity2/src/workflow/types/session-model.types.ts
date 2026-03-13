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
 * → RETURN), `producedByFrameId` records which child frame produced it.
 * This is essential for frame invalidation: if the user navigates BACK
 * past this field or overwrites it, the runtime calls
 * `invalidateFrame(producedByFrameId)` to discard the child's draft
 * entities and facts.
 *
 * For values set directly by the user (SET_FIELD), `producedByFrameId`
 * is undefined.
 */
export interface FieldValue {
  value: EntityRef | string | null;
  /** Frame ID of the child procedure that produced this value, if any */
  producedByFrameId?: string;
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

  /** Remove all draft entities and facts created by the given frame */
  invalidateFrame(frameId: string): void;

  /** Read all draft facts where lh_object_uid or rh_object_uid matches */
  getFactsBySubject(uid: number): DraftFact[];

  /** Reset the entire session (clear all drafts) */
  reset(): void;
}

// ---------------------------------------------------------------------------
// SemanticQueryService
// ---------------------------------------------------------------------------

/**
 * Provides merged KG + draft lookups for field candidate resolution.
 *
 * When resolving candidates for a field, the query service:
 *   1. Runs the GEL query against the knowledge graph
 *   2. Queries the DraftModelSession for matching draft entities
 *   3. Merges both result sets, with draft entities marked via isDraft
 *
 * This ensures that entities defined in a parent or sibling frame are
 * available as candidates in child frames.
 *
 * Implemented by #554.
 */
export interface SemanticQueryService {
  queryCandidates(
    gelQuery: string,
    matchVar: number,
    session: DraftModelSession,
  ): Promise<EntityRef[]>;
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
