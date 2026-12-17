import type { FieldSourceSpec, FieldSpec, RowValue } from "@relica/types";
import type { ProcedureFrame } from "../types/session-model.types";
import type { ProcedureRegistry } from "./procedure-registry";
import { fieldOf, getFieldValue, isEntityRef } from "./frame-state";

type ChildSource = Extract<FieldSourceSpec, { kind: "child-procedure" }>;

/**
 * Why a child frame is being defined (#1157): what the field it goes into
 * states about it, read from the field's "Define new" source, e.g. "toilet
 * is by definition intended to be suitable for a using the bathroom".
 * Undefined for the root, a reopened draft, or a source with no reading.
 */
export function framePurpose(
  registry: ProcedureRegistry,
  stack: ProcedureFrame[],
  frame: ProcedureFrame,
): string | undefined {
  const target = frame.returnTo;
  if (!target || target.editing || !target.fieldId) return undefined;
  const parent = stack.find((f) => f.frameId === target.parentFrameId);
  if (!parent) return undefined;
  const step = registry
    .get(parent.procedureId)
    ?.steps.find((s) => s.id === target.stepId);
  const field = step && fieldOf(step, target.fieldId);
  if (!field) return undefined;
  const column = target.column
    ? field.columns?.find((c) => c.id === target.column)
    : undefined;
  const source = childSource(column ?? field, frame.procedureId);
  if (!source?.reading) return undefined;
  const rows = getFieldValue(parent, target.fieldId, target.stepId);
  const row =
    Array.isArray(rows) && target.row !== undefined
      ? (rows[target.row] as RowValue | undefined)
      : undefined;
  return fillReading(source, {
    parent: parent.subject.name,
    new: frame.subject.name,
    row,
  });
}

/** The field's "Define new" source for this procedure. */
function childSource(
  field: FieldSpec,
  procedureId: string,
): ChildSource | undefined {
  return field.sources.find(
    (s): s is ChildSource =>
      s.kind === "child-procedure" && s.procedureId === procedureId,
  );
}

/**
 * Fill a reading's placeholders. An empty name reads as "the new one" or
 * "the one being defined"; an empty row cell falls back to
 * `readingFallback` (or leaves no reading).
 */
export function fillReading(
  source: { reading?: string; readingFallback?: string },
  values: { parent: string; new: string; row?: RowValue },
): string | undefined {
  if (!source.reading) return undefined;
  let missingCell = false;
  const fill = (template: string) =>
    template.replace(/\{(parent|new|row\.[\w-]+)\}/g, (_, key: string) => {
      if (key === "parent") return values.parent || "the one being defined";
      if (key === "new") return values.new || "the new one";
      const cell = values.row?.[key.slice(4)];
      const text = isEntityRef(cell)
        ? cell.name
        : typeof cell === "string"
          ? cell.trim()
          : "";
      if (!text) missingCell = true;
      return text;
    });
  const reading = fill(source.reading);
  if (!missingCell) return reading;
  return source.readingFallback ? fill(source.readingFallback) : undefined;
}
