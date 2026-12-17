import { randomUUID } from "crypto";
import type {
  EntityRef,
  FieldSpec,
  FieldValueData,
  RowValue,
  StepSpec,
  ValidationIssue,
} from "@relica/types";
import type {
  ProcedureFrame,
  SessionRecord,
} from "../types/session-model.types";
import type { ProcedureRegistry } from "./procedure-registry";
import { DraftModelSession } from "./draft-model-session";
import { buildPayload, subjectName } from "./payload-builder";
import {
  deleteStepValues,
  emptyValue,
  entityRefsIn,
  fieldOf,
  getFieldValue,
  isEmptyValue,
  isEntityRef,
  setFieldValue,
} from "./frame-state";
import { Uid, isDraftId, isUid } from "@relica/types";

/**
 * The modelling session statechart (SCION), and the frame logic its
 * transitions run.
 *
 *   running → NEXT on the root's last step → pending_commit
 *   pending_commit → COMMIT → committed (final)
 *   pending_commit → BACK → running
 *   running | pending_commit → ABORT → aborted (final)
 *
 * SET_FIELD, NEXT (other steps), SKIP, PUSH_CHILD and BACK are targetless on
 * `running`: they change the frame stack only. The machine's own state is
 * one of the four above, saved as its SCION snapshot (#1160); everything else
 * is in the session record.
 *
 * Events are checked by `checkEvent` before they reach the machine, so a
 * transition never has to fail.
 */

export class SessionEventError extends Error {}

export interface SessionContext {
  record: SessionRecord;
  registry: ProcedureRegistry;
  drafts: DraftModelSession;
  /** Set when NEXT was refused; the view model shows its issues. */
  nextRejected: boolean;
}

/** The SCION model factory: pass it straight to `new Statechart(...)`. */
export function createSessionMachineFactory(ctx: SessionContext) {
  return function modelFactory() {
    return {
      states: [
        {
          id: "running",
          transitions: [
            {
              event: "SET_FIELD",
              onTransition: (e: any) => setField(ctx, e.data),
            },
            // NEXT with an empty required field, or a row missing a
            // required cell: refused. Rows left wholly empty are dropped.
            {
              event: "NEXT",
              cond: () => {
                dropEmptyRows(ctx);
                const issues = requiredFieldIssues(ctx);
                ctx.nextRejected = issues.length > 0;
                if (ctx.nextRejected) {
                  activeFrame(ctx).validationIssues = issues;
                  ctx.record.lastValidationIssues = issues;
                }
                return false;
              },
            },
            {
              event: "NEXT",
              target: "pending_commit",
              cond: () => !ctx.nextRejected && finishingRoot(ctx),
              onTransition: () => clearValidation(ctx),
            },
            {
              event: "NEXT",
              cond: () => !ctx.nextRejected && !finishingRoot(ctx),
              onTransition: () => {
                clearValidation(ctx);
                forward(ctx);
              },
            },
            {
              event: "SKIP",
              target: "pending_commit",
              cond: () => finishingRoot(ctx),
              onTransition: () => skipStep(ctx),
            },
            {
              event: "SKIP",
              cond: () => !finishingRoot(ctx),
              onTransition: () => {
                skipStep(ctx);
                forward(ctx);
              },
            },
            {
              event: "PUSH_CHILD",
              onTransition: (e: any) => pushChild(ctx, e.data),
            },
            {
              event: "BACK",
              onTransition: () => back(ctx),
            },
            {
              event: "EDIT_DRAFT",
              onTransition: (e: any) => editDraft(ctx, e.data),
            },
            { event: "ABORT", target: "aborted" },
          ],
        },
        {
          id: "pending_commit",
          transitions: [
            { event: "COMMIT", target: "committed" },
            {
              event: "EDIT_DRAFT",
              target: "running",
              onTransition: (e: any) => editDraft(ctx, e.data),
            },
            {
              event: "BACK",
              target: "running",
              onTransition: () => clearValidation(ctx),
            },
            { event: "ABORT", target: "aborted" },
          ],
        },
        { id: "committed", $type: "final" },
        { id: "aborted", $type: "final" },
      ],
    };
  };
}

// ---------------------------------------------------------------------------
// Checks before an event reaches the machine
// ---------------------------------------------------------------------------

/**
 * Refuse an event the current state can't take, with a message the driver
 * can show: an unknown field, a value of the wrong shape, a child procedure
 * the field doesn't offer, SKIP on a step that can't be skipped.
 */
export function checkEvent(
  ctx: SessionContext,
  event: { type: string; [key: string]: any },
  machineState: string,
): void {
  if (machineState === "committed" || machineState === "aborted") {
    throw new SessionEventError(`The session is ${machineState}`);
  }
  if (
    machineState === "pending_commit" &&
    !["BACK", "ABORT", "EDIT_DRAFT"].includes(event.type)
  ) {
    throw new SessionEventError(
      "The session is waiting to be committed: go back to change it",
    );
  }
  if (event.type === "EDIT_DRAFT") {
    const reason = editDraftRefusal(ctx, event.uid);
    if (reason) throw new SessionEventError(reason);
    return;
  }
  const step = currentStep(ctx);
  switch (event.type) {
    case "SET_FIELD": {
      const field = fieldOf(step, event.fieldId);
      if (!field) {
        throw new SessionEventError(
          `Step "${step.label}" has no field "${event.fieldId}"`,
        );
      }
      checkFieldValue(field, event.value, draftCheck(ctx));
      return;
    }
    case "SKIP":
      if (!step.skippable) {
        throw new SessionEventError(`Step "${step.label}" can't be skipped`);
      }
      return;
    case "PUSH_CHILD": {
      const field = fieldOf(step, event.fieldId);
      const column = event.target?.column
        ? field?.columns?.find((c) => c.id === event.target.column)
        : undefined;
      const offering = column ?? field;
      const offered = offering?.sources.some(
        (s) =>
          s.kind === "child-procedure" && s.procedureId === event.procedureId,
      );
      if (!field || (event.target?.column && !column) || !offered) {
        throw new SessionEventError(
          `"${event.fieldId}" can't define a new one with ${event.procedureId}`,
        );
      }
      ctx.registry.require(event.procedureId);
      return;
    }
    case "NEXT":
    case "BACK":
    case "ABORT":
      return;
    default:
      throw new SessionEventError(`Unknown session event: ${event.type}`);
  }
}

/**
 * A value must have the shape and type its field takes (#1157 review): one
 * value or a list, rows with the field's columns, text for text, an entity
 * (or a typed name where the field takes one), a cardinality, one of the
 * options. A draft may only fill a field that takes drafts of its category,
 * and only once its procedure is done (never the frame's own subject).
 */
export function checkFieldValue(
  field: FieldSpec,
  value: FieldValueData,
  draftAllowed: (uid: Uid, field: FieldSpec) => string | null,
): void {
  if (value === null || value === undefined) return;
  const list = !!(field.many || field.columns);
  if (list !== Array.isArray(value)) {
    throw new SessionEventError(
      list
        ? `"${field.label}" takes a list`
        : `"${field.label}" takes one value, not a list`,
    );
  }
  if (field.columns) {
    for (const row of value as unknown[]) {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        throw new SessionEventError(`"${field.label}" takes rows`);
      }
      for (const [columnId, cell] of Object.entries(row)) {
        const column = field.columns.find((c) => c.id === columnId);
        if (!column) {
          throw new SessionEventError(
            `"${field.label}" has no column "${columnId}"`,
          );
        }
        checkCell(column, cell, draftAllowed);
      }
    }
    return;
  }
  if (field.many) {
    for (const item of value as unknown[]) checkCell(field, item, draftAllowed);
    return;
  }
  checkCell(field, value, draftAllowed);
}

function checkCell(
  field: FieldSpec,
  cell: unknown,
  draftAllowed: (uid: Uid, field: FieldSpec) => string | null,
): void {
  if (cell === null || cell === undefined || cell === "") return;
  const refuse = (what: string): never => {
    throw new SessionEventError(`"${field.label}" takes ${what}`);
  };
  if (field.options?.length) {
    const ok = field.options.some((option) =>
      isEntityRef(option.value)
        ? isEntityRef(cell) && cell.uid === option.value.uid
        : option.value === cell,
    );
    if (!ok) refuse("one of its choices");
    return;
  }
  const type =
    field.valueType ??
    (field.sources.some((s) => s.kind !== "context") ? "entity" : "text");
  if (type === "text") {
    if (typeof cell !== "string") refuse("text");
    return;
  }
  if (type === "cardinality") {
    const c = cell as { min?: unknown; max?: unknown };
    const valid =
      typeof c === "object" &&
      typeof c.min === "number" &&
      c.min >= 0 &&
      (c.max === "n" || (typeof c.max === "number" && c.max >= c.min));
    if (!valid) refuse('a cardinality, e.g. {min: 1, max: "n"}');
    return;
  }
  if (typeof cell === "string") {
    if (!field.sources.some((s) => s.kind === "context")) {
      refuse("an entity picked from the graph, not a typed name");
    }
    return;
  }
  if (!isEntityRef(cell) || !cell.uid || typeof cell.isDraft !== "boolean") {
    refuse("an entity");
  }
  const ref = cell as { uid: Uid; isDraft: boolean };
  // a draft's id is negative text, anything else a UID (#31)
  if (ref.isDraft ? !isDraftId(ref.uid) : !isUid(ref.uid)) refuse("an entity");
  if (ref.isDraft) {
    const reason = draftAllowed(ref.uid, field);
    if (reason) throw new SessionEventError(reason);
  }
}

/** The categories of drafts a field takes: its draft and child sources. */
function draftCategories(ctx: SessionContext, field: FieldSpec): string[] {
  return field.sources.flatMap((source) => {
    if (source.kind === "draft") return source.categories;
    if (source.kind === "child-procedure") {
      const child = ctx.registry.get(source.procedureId);
      return child ? [child.category] : [];
    }
    return [];
  });
}

/**
 * Why a draft can't fill this field, or null when it can: a finished draft,
 * or one still being defined further up the stack (you came here from it,
 * #1157); never the frame's own subject.
 */
export function draftCheck(ctx: SessionContext) {
  return (uid: Uid, field: FieldSpec): string | null => {
    const draft = ctx.drafts.get(uid);
    if (!draft) return `"${field.label}": no such draft in this session`;
    const ancestor = ctx.record.frameStack
      .slice(0, -1)
      .some((frame) => frame.subject.uid === uid);
    if (
      (!draft.complete && !ancestor) ||
      uid === activeFrame(ctx).subject.uid
    ) {
      return `"${field.label}" can't take ${
        draft.name || "a draft"
      } before it is defined`;
    }
    if (!draftCategories(ctx, field).includes(draft.category)) {
      return `"${field.label}" can't take ${draft.name}, a new ${draft.category}`;
    }
    return null;
  };
}

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

function setField(ctx: SessionContext, event: any): void {
  const frame = activeFrame(ctx);
  const field = fieldOf(currentStep(ctx), event.fieldId)!;
  setFieldValue(frame, event.fieldId, event.value ?? emptyValue(field));
  if (field.payloadPath === "name") {
    const procedure = ctx.registry.require(frame.procedureId);
    const name = subjectName(procedure, frame);
    frame.subject = { ...frame.subject, name };
    ctx.drafts.rename(frame.subject.uid, name);
  }
  prune(ctx);
  clearValidation(ctx);
}

/** On from the current step: the next step, or the child's return. */
function forward(ctx: SessionContext): void {
  const frame = activeFrame(ctx);
  if (isLastStep(ctx, frame)) {
    returnToParent(ctx);
  } else {
    const steps = stepsOf(ctx, frame);
    frame.currentStepId = steps[stepIndex(ctx, frame) + 1].id;
  }
}

function skipStep(ctx: SessionContext): void {
  const frame = activeFrame(ctx);
  deleteStepValues(frame, frame.currentStepId);
  if (!frame.skippedStepIds.includes(frame.currentStepId)) {
    frame.skippedStepIds.push(frame.currentStepId);
  }
  prune(ctx);
  clearValidation(ctx);
}

function pushChild(ctx: SessionContext, event: any): void {
  const parent = activeFrame(ctx);
  const procedure = ctx.registry.require(event.procedureId);
  const frameId = randomUUID();
  const name = typeof event.name === "string" ? event.name.trim() : "";
  const draft = ctx.drafts.create({
    name,
    category: procedure.category,
    procedureId: procedure.id,
    payloadType: procedure.payloadType,
    createdByFrameId: frameId,
  });
  const child: ProcedureFrame = {
    frameId,
    procedureId: procedure.id,
    currentStepId: procedure.steps[0].id,
    fieldValues: {},
    skippedStepIds: [],
    validationIssues: [],
    subject: { uid: draft.uid, name, isDraft: true },
    returnTo: {
      parentFrameId: parent.frameId,
      stepId: parent.currentStepId,
      fieldId: event.fieldId,
      row: event.target?.row,
      column: event.target?.column,
    },
  };
  if (name) prefillName(procedure.steps, child, name);
  ctx.record.frameStack.push(child);
  clearValidation(ctx);
}

function back(ctx: SessionContext): void {
  clearValidation(ctx);
  const frame = activeFrame(ctx);
  if (stepIndex(ctx, frame) > 0) {
    // Values stay: going back to look is not changing your mind.
    const steps = stepsOf(ctx, frame);
    frame.currentStepId = steps[stepIndex(ctx, frame) - 1].id;
    frame.skippedStepIds = frame.skippedStepIds.filter(
      (id) => id !== frame.currentStepId,
    );
    return;
  }
  if (ctx.record.frameStack.length > 1) {
    // Back past a child's first step discards the child.
    ctx.record.frameStack.pop();
    prune(ctx);
  }
  // Back on the root's first step does nothing (#1161).
}

/** Why a draft can't be reopened, or null when it can. */
function editDraftRefusal(ctx: SessionContext, uid: unknown): string | null {
  const draft = isDraftId(uid as string)
    ? ctx.drafts.get(uid as Uid)
    : undefined;
  if (!draft) return "No such draft in this session";
  if (ctx.record.frameStack.some((frame) => frame.subject.uid === draft.uid)) {
    return `${draft.name || "This draft"} is already open`;
  }
  if (!draft.complete || !draft.frameValues) {
    return `${draft.name || "This draft"} can't be reopened`;
  }
  ctx.registry.require(draft.procedureId);
  return null;
}

/**
 * Reopen a finished draft (EDIT_DRAFT): its procedure again, from the first
 * step, with the values it had. Its entity stays where it is used.
 */
function editDraft(ctx: SessionContext, event: any): void {
  const draft = ctx.drafts.get(event.uid)!;
  const procedure = ctx.registry.require(draft.procedureId);
  const parent = activeFrame(ctx);
  const values = structuredClone(draft.frameValues!);
  ctx.record.frameStack.push({
    frameId: randomUUID(),
    procedureId: procedure.id,
    currentStepId: procedure.steps[0].id,
    fieldValues: values.fieldValues,
    skippedStepIds: values.skippedStepIds,
    validationIssues: [],
    subject: { uid: draft.uid, name: draft.name, isDraft: true },
    returnTo: {
      parentFrameId: parent.frameId,
      stepId: parent.currentStepId,
      editing: true,
    },
  });
  clearValidation(ctx);
}

/** A child is done: keep its payload and put its entity where it was asked for. */
function returnToParent(ctx: SessionContext): void {
  const child = ctx.record.frameStack.pop()!;
  const procedure = ctx.registry.require(child.procedureId);
  const payload = buildPayload(procedure, child);
  ctx.drafts.complete(child.subject.uid, payload, {
    fieldValues: child.fieldValues,
    skippedStepIds: child.skippedStepIds,
  });
  const target = child.returnTo!;
  const parent = activeFrame(ctx);
  if (target.editing || !target.fieldId) {
    // A reopened draft: it is already where it is used.
    ctx.drafts.rename(child.subject.uid, subjectName(procedure, child));
    parent.currentStepId = target.stepId;
    prune(ctx);
    return;
  }
  const entity: EntityRef = {
    uid: child.subject.uid,
    name: subjectName(procedure, child),
    isDraft: true,
  };
  const field = fieldOf(
    stepsOf(ctx, parent).find((s) => s.id === target.stepId)!,
    target.fieldId,
  )!;
  const current = getFieldValue(parent, target.fieldId, target.stepId);
  let value: FieldValueData;
  if (field.columns && target.column) {
    const rows = (Array.isArray(current) ? [...current] : []) as RowValue[];
    const index = target.row ?? rows.length;
    rows[index] = { ...(rows[index] ?? {}), [target.column]: entity };
    value = rows;
  } else if (field.many) {
    const items = (Array.isArray(current) ? current : []) as EntityRef[];
    value = [...items, entity];
  } else {
    value = entity;
  }
  setFieldValue(parent, target.fieldId, value, target.stepId);
  parent.currentStepId = target.stepId;
  prune(ctx);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function activeFrame(ctx: SessionContext): ProcedureFrame {
  const stack = ctx.record.frameStack;
  return stack[stack.length - 1];
}

export function stepsOf(
  ctx: SessionContext,
  frame: ProcedureFrame,
): StepSpec[] {
  return ctx.registry.require(frame.procedureId).steps;
}

export function currentStep(ctx: SessionContext): StepSpec {
  const frame = activeFrame(ctx);
  const step = stepsOf(ctx, frame).find((s) => s.id === frame.currentStepId);
  if (!step) {
    throw new Error(`Step ${frame.currentStepId} not in ${frame.procedureId}`);
  }
  return step;
}

export function stepIndex(ctx: SessionContext, frame: ProcedureFrame): number {
  return stepsOf(ctx, frame).findIndex((s) => s.id === frame.currentStepId);
}

function isLastStep(ctx: SessionContext, frame: ProcedureFrame): boolean {
  const steps = stepsOf(ctx, frame);
  const index = stepIndex(ctx, frame);
  return steps[index].terminal === true || index === steps.length - 1;
}

const finishingRoot = (ctx: SessionContext) =>
  ctx.record.frameStack.length === 1 && isLastStep(ctx, activeFrame(ctx));

function requiredFieldIssues(ctx: SessionContext): ValidationIssue[] {
  const frame = activeFrame(ctx);
  const fieldIssues: ValidationIssue[] = currentStep(ctx)
    .fields.filter(
      (field) => field.required && isEmptyValue(getFieldValue(frame, field.id)),
    )
    .map((field) => ({
      severity: "error" as const,
      fieldId: field.id,
      code: "REQUIRED_FIELD_MISSING",
      message: `${field.label} is required`,
    }));
  return [...fieldIssues, ...rowIssues(ctx)];
}

/** Is every cell of the row empty? */
const isEmptyRow = (row: unknown): boolean =>
  !row ||
  typeof row !== "object" ||
  Object.values(row as RowValue).every((cell) =>
    isEmptyValue(cell as FieldValueData),
  );

/** Drop the current step's rows that were added and never filled in. */
function dropEmptyRows(ctx: SessionContext): void {
  const frame = activeFrame(ctx);
  for (const field of currentStep(ctx).fields) {
    if (!field.columns) continue;
    const rows = getFieldValue(frame, field.id);
    if (!Array.isArray(rows)) continue;
    const kept = (rows as RowValue[]).filter((row) => !isEmptyRow(row));
    if (kept.length !== rows.length) setFieldValue(frame, field.id, kept);
  }
}

/** Each row's required cells, e.g. "Defining aspects, row 1: Value is required". */
function rowIssues(ctx: SessionContext): ValidationIssue[] {
  const frame = activeFrame(ctx);
  return currentStep(ctx).fields.flatMap((field) => {
    const rows = getFieldValue(frame, field.id);
    if (!field.columns || !Array.isArray(rows)) return [];
    return (rows as RowValue[]).flatMap((row, index) =>
      field
        .columns!.filter(
          (column) =>
            column.required && isEmptyValue(row?.[column.id] as FieldValueData),
        )
        .map((column) => ({
          severity: "error" as const,
          fieldId: field.id,
          code: "REQUIRED_FIELD_MISSING",
          message: `${field.label}, row ${index + 1}: ${column.label} is required`,
        })),
    );
  });
}

function clearValidation(ctx: SessionContext): void {
  ctx.nextRejected = false;
  ctx.record.lastValidationIssues = [];
  activeFrame(ctx).validationIssues = [];
}

/** Put a name into the procedure's name field, wherever it is. */
export function prefillName(
  steps: StepSpec[],
  frame: ProcedureFrame,
  name: string,
): void {
  for (const step of steps) {
    const field = step.fields.find((f) => f.payloadPath === "name");
    if (field) {
      setFieldValue(frame, field.id, name, step.id);
      return;
    }
  }
}

/** Drop drafts nothing live refers to (#1163). */
function prune(ctx: SessionContext): void {
  const roots = new Set<Uid>();
  for (const frame of ctx.record.frameStack) {
    roots.add(frame.subject.uid);
    for (const { value } of Object.values(frame.fieldValues)) {
      for (const ref of entityRefsIn(value))
        if (ref.isDraft) roots.add(ref.uid);
    }
  }
  ctx.drafts.prune(roots);
}
