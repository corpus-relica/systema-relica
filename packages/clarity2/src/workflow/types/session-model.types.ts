/**
 * Internal shapes of the modelling session runtime (#1157). The wire
 * contract is in @relica/types (write-path.ts) and websocket-contracts
 * (clarity/session-events.ts).
 *
 * Everything here is plain data, so a session can be saved and restored
 * (#1160): the statechart's own state travels as its SCION snapshot.
 *
 * @see ../WRITE_PATH_SEMANTICS.md
 */
import type {
  DraftEntity,
  EntityRef,
  FieldValueData,
  ModellingModelType,
  ModellingPayload,
  ProcedureSummary,
  SessionActor,
  SessionPreview,
  SessionStatus,
  StepSpec,
  ValidationIssue,
} from "@relica/types";
import { Uid } from "@relica/types";

// ---------------------------------------------------------------------------
// Procedures
// ---------------------------------------------------------------------------

/**
 * A procedure: its steps (data, shown to the person and to an agent) and the
 * #1106 payload they fill. Fields name where their value lands
 * (`payloadPath`); `finalizePayload` fills what follows from the rest, such
 * as a defining aspect's default name.
 */
export interface ProcedureDefinition extends ProcedureSummary {
  steps: StepSpec[];
  /** The payload with nothing filled in; `uid` and `name` are set later. */
  emptyPayload(): ModellingPayload;
  finalizePayload?(payload: any, context: FinalizeContext): any;
}

/** What finalizePayload knows beyond the payload. */
export interface FinalizeContext {
  subjectName: string;
  /** The name of an entity a field of the frame refers to. */
  nameOf(uid: Uid | null): string;
}

// ---------------------------------------------------------------------------
// Frames
// ---------------------------------------------------------------------------

/** A value with the frames of child procedures that produced parts of it. */
export interface FieldValue {
  value: FieldValueData;
}

/** Where a child procedure's new entity goes when it returns. */
export interface ReturnTarget {
  parentFrameId: string;
  stepId: string;
  /** The field the new entity goes into; absent when a finished draft is reopened. */
  fieldId?: string;
  row?: number;
  column?: string;
  /**
   * The frame reopens a finished draft (EDIT_DRAFT): its entity is already
   * where it is used, so finishing only replaces its payload.
   */
  editing?: boolean;
}

export interface ProcedureFrame {
  frameId: string;
  procedureId: string;
  currentStepId: string;
  /** Values by `stepId::fieldId`. */
  fieldValues: Record<string, FieldValue>;
  /** Steps skipped on the way; their values are dropped from the payload. */
  skippedStepIds: string[];
  validationIssues: ValidationIssue[];
  /** The draft entity this frame defines (#1163). */
  subject: EntityRef;
  /** Present on a child frame: where its entity goes. */
  returnTo?: ReturnTarget;
}

// ---------------------------------------------------------------------------
// Drafts
// ---------------------------------------------------------------------------

/** A draft entity with the payload its procedure produced (#1163). */
export interface DraftRecord extends DraftEntity {
  /** The payload, once its procedure is done; other drafts as `{draft: id}`. */
  payload?: ModellingPayload;
  payloadType: ModellingModelType;
  /** Order in which drafts completed: ties broken this way after references. */
  completedSeq?: number;
  /** The finished frame's values, so the draft can be reopened (EDIT_DRAFT). */
  frameValues?: Pick<ProcedureFrame, "fieldValues" | "skippedStepIds">;
}

export interface DraftModelState {
  /** How many draft ids were handed out; the last is `draftId(uidCounter)`. */
  uidCounter: number;
  completedCounter: number;
  records: DraftRecord[];
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/** One change to a session, for provenance: who did what, when (#1161). */
export interface SessionHistoryEntry {
  at: string;
  actor: SessionActor;
  event: string;
  stepId?: string;
  fieldId?: string;
  fromProposalId?: string;
}

/** A whole session as plain data (#1160). */
export interface SessionRecord {
  /** The stored shape's version (`SESSION_SCHEMA_VERSION`); the file store sets it. */
  schemaVersion?: number;
  sessionId: string;
  ownerUserId: string;
  procedureId: string;
  frameStack: ProcedureFrame[];
  drafts: DraftModelState;
  /** SCION snapshot of the statechart. */
  machine: unknown;
  status: SessionStatus;
  lastValidationIssues: ValidationIssue[];
  preview?: SessionPreview;
  history: SessionHistoryEntry[];
  /**
   * An earlier commit whose outcome is unknown (e.g. it timed out after
   * Archivist may have written it): further commits are refused, so the
   * same kinds are never written twice.
   */
  commitUncertain?: string;
  createdAt: string;
  updatedAt: string;
}
