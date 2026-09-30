/**
 * Modelling session contracts (#1157).
 *
 * A client (Viewfinder) sends requests to Portal; Portal adds who is asking
 * (`actor`) and what they may read (`readContext`), both from the session and
 * never from the payload (#990, #1159), and forwards them to Clarity2. After
 * every change Portal pushes the new view model to the owner's sockets as
 * `SESSION_STATE` (#1161).
 *
 * Errors are ordinary rejected requests (#1161): a denied, unknown or invalid
 * request never comes back as data.
 *
 * @see @relica/types write-path.ts for the view model
 */

import type {
  EntityRef,
  FieldValueData,
  ProcedureSummary,
  ReadContext,
  SessionActor,
  SessionSummary,
  StepSuggestions,
  StepViewModel,
} from "@relica/types";
import type { Fact } from "@relica/types";
import type { DeleteScope } from "../archivist/delete-scope";

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export const SessionActions = {
  /** Start a session. */
  INIT: "modelling/session-init",
  /** Drive a session: SET_FIELD, NEXT, SKIP, PUSH_CHILD, BACK, EDIT_DRAFT. */
  EVENT: "modelling/session-event",
  /** Server → client: the session's new view model, after any change. */
  STATE: "modelling/session-state",
  /** Read a session's current view model (resume after a reload). */
  GET: "modelling/session-get",
  /** The caller's open sessions. */
  LIST: "modelling/session-list",
  /** The procedures a session can start with. */
  LIST_PROCEDURES: "modelling/session-list-procedures",
  /** Write the session's facts to the graph. */
  COMMIT: "modelling/session-commit",
  /** Discard the session. */
  ABORT: "modelling/session-abort",
  /** Ask the agent for proposals for the current step (#1170). */
  SUGGEST: "modelling/session-suggest",
  /** Server → client: the agent's proposals, or why there are none (#1170). */
  SUGGESTIONS: "modelling/session-suggestions",
} as const;

export type SessionActionType =
  (typeof SessionActions)[keyof typeof SessionActions];

// ---------------------------------------------------------------------------
// Events a driver sends
// ---------------------------------------------------------------------------

export type ClientSessionEvent =
  | SetFieldEvent
  | NextEvent
  | SkipEvent
  | PushChildEvent
  | BackEvent
  | EditDraftEvent;

/** All session events, including the runtime's own RETURN. */
export type SessionEvent = ClientSessionEvent | ReturnEvent;

/**
 * Set a field of the active frame's current step. The value's shape follows
 * the field's spec: an entity or text, a list, or a list of rows.
 * `fromProposalId` records the agent proposal it accepts (#1170).
 */
export interface SetFieldEvent {
  type: "SET_FIELD";
  fieldId: string;
  value: FieldValueData;
  fromProposalId?: string;
}

/** Commit the current step and advance; refused while a required field is empty. */
export interface NextEvent {
  type: "NEXT";
}

/** Skip an optional step; whatever it held is dropped. */
export interface SkipEvent {
  type: "SKIP";
}

/**
 * "Define new": push a child procedure whose new entity comes back into
 * `fieldId`. For a list field the entity is added; for a row field it lands
 * in `target.column` of row `target.row` (a new row when `row` is omitted).
 */
export interface PushChildEvent {
  type: "PUSH_CHILD";
  fieldId: string;
  procedureId: string;
  target?: { row?: number; column?: string };
  /** A name to start from, e.g. what the person typed before "Define new". */
  name?: string;
}

/**
 * Go back one step. On the first step of a child frame the child is
 * discarded; on the first step of the root it does nothing (#1161).
 */
export interface BackEvent {
  type: "BACK";
}

/**
 * Reopen a draft whose procedure is done, to change it: its procedure runs
 * again from the first step with the values it had. Finishing it replaces
 * the draft's payload; Back past its first step leaves the draft as it was.
 * Also taken while the session waits to be committed.
 */
export interface EditDraftEvent {
  type: "EDIT_DRAFT";
  uid: number;
}

/** The runtime's own event when a child procedure finishes. Never sent by a driver. */
export interface ReturnEvent {
  type: "RETURN";
  childFrameId: string;
  returnValue: EntityRef | null;
}

// ---------------------------------------------------------------------------
// What Portal adds to every forwarded request
// ---------------------------------------------------------------------------

/** Stamped by Portal from the session; a client's claim is ignored. */
export interface SessionCaller {
  actor: SessionActor;
  readContext: ReadContext;
}

// ---------------------------------------------------------------------------
// Requests and responses (client → Portal shapes; Portal adds SessionCaller)
// ---------------------------------------------------------------------------

/**
 * Values to start from, per step (#1161): `{ stepId: { fieldId: value } }`.
 * Field ids repeat across steps, so the step is always named.
 */
export type SessionPrefill = Record<string, Record<string, FieldValueData>>;

export interface SessionInitRequest {
  procedureId: string;
  prefill?: SessionPrefill;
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

export interface SessionGetRequest {
  sessionId: string;
}
export type SessionGetResponse = SessionEventResponse;

export type SessionListRequest = Record<string, never>;
export interface SessionListResponse {
  sessions: SessionSummary[];
}

export type SessionListProceduresRequest = Record<string, never>;
export interface SessionListProceduresResponse {
  procedures: ProcedureSummary[];
}

/**
 * Commit what the person was shown: `previewKey` is the key of the preview
 * they reviewed, and a commit whose session has changed since is refused.
 */
export interface SessionCommitRequest {
  sessionId: string;
  previewKey: string;
  collectionUid: number;
}
/** What Portal forwards to Clarity2 for a commit (#1102). */
export interface SessionCommitForward
  extends SessionCommitRequest,
    SessionCaller {
  callerScope: DeleteScope;
  author: string;
}
export interface SessionCommitResponse {
  sessionId: string;
  persistedFacts: Fact[];
}

export interface SessionAbortRequest {
  sessionId: string;
}
export interface SessionAbortResponse {
  sessionId: string;
}

/**
 * Push: the session changed. `viewModel` is null once it was committed or
 * discarded (another tab still showing it learns it is gone).
 */
export interface SessionStateEvent {
  sessionId: string;
  viewModel: StepViewModel | null;
}

/** Ask the agent for proposals for the session's current step (#1170). */
export interface SessionSuggestRequest {
  sessionId: string;
}
/** Acknowledged at once; the proposals arrive as SUGGESTIONS. */
export interface SessionSuggestResponse {
  requestId: string;
}
/** Push: the agent's proposals, or an error in plain words. */
export interface SessionSuggestionsEvent {
  requestId: string;
  sessionId: string;
  suggestions?: StepSuggestions;
  error?: string;
}
