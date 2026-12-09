/**
 * Modelling session contracts (#1157): the shared shapes between Clarity2's
 * session runtime and whoever drives a session (Viewfinder today, an agent
 * later). Transport-agnostic.
 *
 * A session walks a procedure (a stack of steps with nested "define new"
 * child procedures). Its fields fill a #1106 modelling payload; the same
 * writers the Modelling forms use turn the payloads into facts at preview and
 * commit. Nothing reaches the graph until the person commits.
 *
 * @see packages/clarity2/src/workflow/WRITE_PATH_SEMANTICS.md
 * @see docs/dev/ADR/028-modelling-sessions.md
 */
import type { Cardinality, ModellingModelType } from "./modelling";
import type { Uid } from "./uid";

// ---------------------------------------------------------------------------
// Who is asking, and what they may read
// ---------------------------------------------------------------------------

/**
 * What a caller may read, described by Portal from the session, never taken
 * from a payload (#990). One object rather than a bare collections array, so
 * a later read handle (a staging workspace, #1158) joins it without changing
 * every signature.
 */
export interface ReadContext {
  visibleCollections: Uid[];
}

/**
 * Who sent a session request. Portal stamps it; a payload's own claim is
 * ignored. `user` is a person on their own socket; `agent` is an agent acting
 * for that person (a later modeller job, #1157).
 */
export interface SessionActor {
  userId: string;
  kind: "user" | "agent";
}

// ---------------------------------------------------------------------------
// Entities and values
// ---------------------------------------------------------------------------

/**
 * A reference to an entity in the graph or in the session's draft.
 * `isDraft` marks an entity a child procedure is defining; its UID is the
 * session's own draft id, negative text ("-1", "-2", …, `isDraftId`), which
 * a built payload carries as a `{draft: id}` marker (#31). It becomes a
 * temporary UID at preview and a real one only at commit.
 */
export interface EntityRef {
  uid: Uid;
  name: string;
  isDraft: boolean;
}

/** One cell of a row, or a single field's value. */
export type CellValue = EntityRef | string | Cardinality | null;

/** One row of a list field: its cells, by column id. */
export type RowValue = Record<string, CellValue>;

/**
 * A field's value: one entity or text, a list of them, or a list of rows.
 * The field's spec says which.
 */
export type FieldValueData = CellValue | EntityRef[] | string[] | RowValue[];

/**
 * An entity a child procedure is defining in this session (#1163). It has no
 * facts of its own until commit; its payload is kept here once its procedure
 * is done.
 */
export interface DraftEntity {
  uid: Uid;
  name: string;
  /** The category of what its procedure defines: physical-object, aspect, … */
  category: string;
  procedureId: string;
  /** The frame that is defining (or defined) it; for invalidation. */
  createdByFrameId: string;
  /** True once its procedure returned it to the parent. */
  complete: boolean;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type ValidationSeverity = "error" | "warning" | "info";

/** A problem with a field (`fieldId`) or with the step as a whole. */
export interface ValidationIssue {
  severity: ValidationSeverity;
  fieldId?: string;
  code: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Procedures, steps and fields
// ---------------------------------------------------------------------------

/**
 * A search the person (or agent) runs to pick an entity (#1169): kinds under
 * `uid` (the kind itself included), individuals classified under it
 * (`individuals-of`), or its values, the qualifications (1726) of it and its
 * subtypes (`values-of`, #1209: search:hybrid lists values only when asked).
 * `fromColumn` takes the kind from another cell of the same row instead, e.g.
 * a value picked among the qualifications of the row's aspect kind.
 */
export interface SearchSpec {
  type: "constraint" | "individuals-of" | "values-of";
  uid?: Uid;
  fromColumn?: string;
  /** Plain words for the picker, e.g. "kinds of physical object". */
  label?: string;
}

/**
 * Named queries whose bounded results the step offers as suggestions
 * (#1169). Each lives in Clarity2's SemanticQueryService.
 */
export type SuggestionQueryId =
  /** Aspect kinds the subject's supertypes' subtypes are told apart by (5652). */
  | "discriminating-aspects-of-supertypes"
  /** Kinds of role the subject's supertypes can play by definition (5343). */
  | "roles-of-supertypes";

/**
 * Where a field's value comes from.
 *
 * - `context`: typed by the person or agent (text), or seeded.
 * - `search`: picked from the graph with a search (#1169).
 * - `suggestions`: a bounded list from a named query, offered first.
 * - `draft`: entities defined earlier in this session, of these categories.
 * - `child-procedure`: "Define new": push a child procedure whose new entity
 *   comes back into this field. `reading` says what the field states about
 *   the new entity, so the child can show why it is being defined:
 *   `{parent}` and `{new}` are the two entities' names, `{row.<column>}` a
 *   cell of the row it lands in; `readingFallback` when a cell is empty.
 */
export type FieldSourceSpec =
  | { kind: "context" }
  | { kind: "search"; search: SearchSpec }
  | { kind: "suggestions"; query: SuggestionQueryId }
  | { kind: "draft"; categories: string[] }
  | {
      kind: "child-procedure";
      procedureId: string;
      label?: string;
      reading?: string;
      readingFallback?: string;
    };

/**
 * `text`: free text. `entity`: an entity reference. `cardinality`: "min,max"
 * (max "n" for no maximum).
 */
export type FieldValueType = "text" | "entity" | "cardinality";

export interface FieldSpec {
  id: string;
  label: string;
  required: boolean;
  /** What the field asks, in plain words, for the person and for an agent. */
  description?: string;
  /** Defaults to `entity` when any source picks one, else `text`. */
  valueType?: FieldValueType;
  /** A list of values rather than one. */
  many?: boolean;
  /** A list of rows, each with these cells. Implies `many`. */
  columns?: FieldSpec[];
  sources: FieldSourceSpec[];
  /**
   * A fixed set of choices, instead of free text or a search: an entity
   * (e.g. one of the "by definition involved as" relations) or a text value.
   */
  options?: Array<{ value: EntityRef | string; label: string }>;
  /**
   * Where the value lands in the procedure's payload (#1162), e.g.
   * `supertypes.0`, `alt_names.synonyms`. For a column: the key within the
   * row's payload object.
   */
  payloadPath?: string;
  /**
   * Offer NOUS's definition suggestion (✨) for this text field: the clause
   * that completes "is a <supertype> …".
   */
  suggestDefinition?: { supertypeField: string; nameField: string };
}

export interface StepSpec {
  id: string;
  label: string;
  description: string;
  fields: FieldSpec[];
  terminal?: boolean;
  skippable?: boolean;
}

/** A procedure as a picker lists it. */
export interface ProcedureSummary {
  id: string;
  label: string;
  description: string;
  /** The category of what it defines: physical-object, aspect, role, … */
  category: string;
  /** The #1106 payload its fields fill. */
  payloadType: ModellingModelType;
  /** Offered as a starting point (some procedures are only children). */
  rootable: boolean;
}

// ---------------------------------------------------------------------------
// Candidates
// ---------------------------------------------------------------------------

/** An entity offered for a field, with where it came from. */
export interface OptionRef extends EntityRef {
  source: "kg" | "draft";
  /** Why it is offered, in plain words. */
  rationale?: string;
  /**
   * A draft still being defined further up the stack (you came here from
   * it): offered, and its rationale says what it already states (#1157).
   */
  inProgress?: boolean;
  derivedFrom?: EntityRef[];
}

// ---------------------------------------------------------------------------
// Preview (#1162)
// ---------------------------------------------------------------------------

/** A fact the commit would write, as the preview shows it. */
export interface PreviewFact {
  lh_object_uid: Uid;
  lh_object_name: string;
  rel_type_uid: Uid;
  rel_type_name: string;
  rh_object_uid: Uid;
  rh_object_name: string;
  partial_definition?: string;
  full_definition?: string;
  [column: string]: unknown;
}

/**
 * Archivist's verdict on the preview's facts (#1105), the same shape as the
 * form preview's `PreviewFactCheck`: `unavailable` when it could not be
 * asked; Archivist decides again at commit.
 */
export interface SessionFactCheck {
  status: "checked" | "unavailable";
  valid?: boolean;
  message?: string;
  validationErrors: Array<{
    index: number;
    message: string;
    [k: string]: unknown;
  }>;
}

/**
 * What a commit would write now: every payload of the session (the root and
 * each completed child) through its writer, with Clarity2's checks and
 * Archivist's dry run. `key` identifies these exact payloads: a commit names
 * the key it was shown, and is refused if the session has changed since.
 */
export interface SessionPreview {
  key: string;
  facts: PreviewFact[];
  errors: string[];
  warnings: string[];
  factCheck?: SessionFactCheck;
  /**
   * The session changed since this preview (a field was set); the next step
   * change refreshes it. A commit always previews afresh.
   */
  stale?: boolean;
}

// ---------------------------------------------------------------------------
// View model
// ---------------------------------------------------------------------------

export interface FrameSummary {
  frameId: string;
  procedureId: string;
  currentStepId: string;
  label: string;
  /** What the frame is defining, once it has a name. */
  subjectName?: string;
  /** The draft id of what it is defining ("-1", …). */
  subjectUid?: Uid;
  /** A finished draft reopened to change it (EDIT_DRAFT): Back leaves it as it was. */
  editing?: boolean;
  /**
   * Why a child is being defined: what the field it goes into states about
   * it, e.g. "toilet is by definition intended to be suitable for a using
   * the bathroom" (#1157).
   */
  purpose?: string;
}

export interface ResolvedField {
  spec: FieldSpec;
  currentValue: FieldValueData;
  /** Suggestions and drafts offered for this field (or its columns). */
  candidates: OptionRef[];
  /** Per column of a row field. */
  columnCandidates?: Record<string, OptionRef[]>;
  validationIssues: ValidationIssue[];
  isLoading: boolean;
}

export type SessionStatus =
  | "in-progress"
  | "pending-commit"
  | "committed"
  | "aborted";

/** Everything a driver needs to render (or reason about) the session now. */
export interface StepViewModel {
  sessionId: string;
  /** Execution stack, root first, active frame last. */
  stack: FrameSummary[];
  activeFrame: FrameSummary;
  currentStep: StepSpec;
  /** 1-based position of the current step in its procedure, and the count. */
  stepNumber: number;
  stepCount: number;
  resolvedFields: ResolvedField[];
  isTerminalStep: boolean;
  /** True when the active frame is the root and on its first step. */
  isFirstStepOfRoot: boolean;
  drafts: DraftEntity[];
  validationIssues: ValidationIssue[];
  status: SessionStatus;
  /** Computed after each step and at pending-commit, not on every keystroke. */
  preview?: SessionPreview;
  updatedAt: string;
}

/** A session as a "my open sessions" list shows it. */
export interface SessionSummary {
  sessionId: string;
  procedureId: string;
  procedureLabel: string;
  subjectName?: string;
  currentStepLabel: string;
  status: SessionStatus;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Agent proposals (#1170)
// ---------------------------------------------------------------------------

/**
 * A value an agent proposes for a field. It sets nothing: accepting it is the
 * person's own SET_FIELD, which records the proposal it came from.
 */
export interface FieldProposal {
  id: string;
  fieldId: string;
  /** Row index and column, for a cell of a row field. */
  row?: number;
  column?: string;
  value: EntityRef | string;
  /** 0–1. */
  confidence: number;
  reasons: string;
  alternatives: Array<{ value: EntityRef | string; reasons?: string }>;
}

/** "This needs a … that doesn't exist yet": a child procedure to push. */
export interface DefineNewHint {
  kind: "define-new";
  fieldId: string;
  procedureId: string;
  name: string;
  reason: string;
}

export interface StepSuggestions {
  sessionId: string;
  stepId: string;
  proposals: FieldProposal[];
  hints: DefineNewHint[];
  /** Plain explanations of the step's terms. */
  explanations: string[];
}
