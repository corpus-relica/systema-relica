/**
 * Write-path session event contracts.
 *
 * These types define the transport-agnostic event model for the
 * SCION.core + DraftModel write-path architecture. The actual transport
 * (REST vs WebSocket) and adapter layer is decided in #555/#556.
 *
 * @see @relica/types write-path.ts for EntityRef, StepViewModel, etc.
 */

import type {
  EntityRef,
  StepViewModel,
} from '@relica/types';
import type { Fact } from '@relica/types';
import type { DeleteScope } from '../archivist/delete-scope';

// ---------------------------------------------------------------------------
// Session action constants
// ---------------------------------------------------------------------------

export const SessionActions = {
  /** Client → server: start a new modelling session */
  INIT: 'modelling/session-init',
  /** Client → server: send a session event (SET_FIELD, NEXT, etc.) */
  EVENT: 'modelling/session-event',
  /** Server → client: push updated StepViewModel */
  STATE: 'modelling/session-state',
  /** Client → server: persist draft facts to KG */
  COMMIT: 'modelling/session-commit',
  /** Client → server: discard session without persisting */
  ABORT: 'modelling/session-abort',
} as const;

export type SessionActionType = typeof SessionActions[keyof typeof SessionActions];

// ---------------------------------------------------------------------------
// Session event discriminated union
// ---------------------------------------------------------------------------

/**
 * Events the client (frontend) can send to drive the session.
 * Discriminated on the `type` field.
 *
 * RETURN is excluded — it is a runtime-internal event emitted when a
 * child procedure completes, not something the client sends directly.
 */
export type ClientSessionEvent =
  | SetFieldEvent
  | NextEvent
  | SkipEvent
  | PushChildEvent
  | BackEvent;

/**
 * All session events including runtime-internal ones.
 * Use `ClientSessionEvent` for client-facing contracts.
 */
export type SessionEvent =
  | ClientSessionEvent
  | ReturnEvent;

/**
 * SET_FIELD: user selects or types a value for a field.
 *
 * May trigger candidate re-query if downstream fields depend on the
 * changed field's value.
 */
export interface SetFieldEvent {
  type: 'SET_FIELD';
  fieldId: string;
  value: EntityRef | string | null;
}

/**
 * NEXT: user commits the current step and advances to the next.
 *
 * The session validates all required fields before accepting. If
 * validation fails, the server responds with the same StepViewModel
 * plus populated `validationIssues` — no state transition occurs.
 */
export interface NextEvent {
  type: 'NEXT';
}

/**
 * SKIP: user skips an optional step.
 *
 * Only valid when `StepSpec.skippable === true`. Emitting draft facts
 * for the skipped step is suppressed.
 */
export interface SkipEvent {
  type: 'SKIP';
}

/**
 * PUSH_CHILD: user requests to define a new entity inline via a
 * child procedure.
 *
 * Pushes a new ProcedureFrame onto the stack. When the child completes,
 * a RETURN event carries the result back to the parent's `fieldId`.
 *
 * This is the generic form — it replaces domain-specific DEF_KIND /
 * DEF_ASPECT / DEF_RELATION variants for extensibility.
 */
export interface PushChildEvent {
  type: 'PUSH_CHILD';
  /** The parent field that will receive the child's return value */
  fieldId: string;
  /** Which procedure to invoke as a child */
  procedureId: string;
  /** Optional seed context — pre-fills fields in the child procedure */
  seedContext?: Record<string, EntityRef | string>;
}

/**
 * RETURN: emitted by the runtime (not by the user directly) when a
 * child procedure reaches its terminal step and the user commits.
 *
 * Child return semantics:
 *   1. Child frame is popped from the stack.
 *   2. `returnValue` is injected into the parent frame at the field
 *      identified by the child's `PushChildEvent.fieldId`.
 *   3. DraftFacts from the child are merged into the DraftModelSession.
 *   4. Parent frame is re-rendered with the injected value.
 *
 * If the child is cancelled (user navigates back past the first child
 * step), `returnValue` is null, the parent field is left empty, and
 * no child draft facts are merged.
 */
export interface ReturnEvent {
  type: 'RETURN';
  childFrameId: string;
  returnValue: EntityRef | null;
}

/**
 * BACK: user navigates to the previous step within the current frame.
 *
 * If on the first step of a child frame, the child frame is popped
 * without injecting a return value (discard).
 *
 * Frame invalidation semantics:
 *   If navigating back past a field whose value was produced by a child
 *   procedure (via PUSH_CHILD → RETURN), the child's draft entities and
 *   facts are invalidated and removed from DraftModelSession.
 */
export interface BackEvent {
  type: 'BACK';
}

// ---------------------------------------------------------------------------
// Wire-format request / response shapes
// ---------------------------------------------------------------------------

export interface SessionInitRequest {
  procedureId: string;
  /** Optional seed context — pre-fills fields before first step renders */
  initialContext?: Record<string, EntityRef | string>;
  /** Collection scope for KG queries — filters results to user-visible collections */
  visibleCollections?: number[];
}

export interface SessionInitResponse {
  sessionId: string;
  viewModel: StepViewModel;
}

export interface SessionEventRequest {
  sessionId: string;
  event: ClientSessionEvent;
}

export interface SessionEventResponse {
  sessionId: string;
  viewModel: StepViewModel;
}

export interface SessionCommitRequest {
  sessionId: string;
  collectionUid: number;
  collectionName: string;
  /** Portal's description of the caller, for Archivist to decide (#1102). */
  callerScope?: DeleteScope;
  /** The session's username, stamped on the committed facts (#1102). */
  author?: string;
}

export interface SessionCommitResponse {
  sessionId: string;
  persistedFacts: Fact[];
  /** Maps draft (negative) UIDs to real (positive) UIDs allocated at persist time */
  uidMap?: Record<number, number>;
  error?: string;
}

export interface SessionAbortRequest {
  sessionId: string;
}

export interface SessionAbortResponse {
  sessionId: string;
}
