import type {
  FieldSpec,
  FieldValueData,
  ModellingPayload,
} from "@relica/types";
import type {
  ProcedureDefinition,
  ProcedureFrame,
} from "../types/session-model.types";
import { entityRefsIn, getFieldValue, isEntityRef } from "./frame-state";

/**
 * A frame's fields as its procedure's #1106 payload (#1162): each field's
 * value lands at its `payloadPath`. Entities become their UIDs (a draft's is
 * negative until commit), text stays text, lists become arrays and rows
 * become objects keyed by each column's `payloadPath`. Skipped steps add
 * nothing. The procedure's `finalizePayload` then fills what follows from
 * the rest.
 *
 * The writers decide what the payload means: this never writes a fact.
 */
export function buildPayload(
  procedure: ProcedureDefinition,
  frame: ProcedureFrame,
): ModellingPayload {
  const payload: any = procedure.emptyPayload();
  const names = new Map<number, string>();
  for (const { value } of Object.values(frame.fieldValues)) {
    for (const ref of entityRefsIn(value)) names.set(ref.uid, ref.name);
  }

  for (const step of procedure.steps) {
    if (frame.skippedStepIds.includes(step.id)) continue;
    for (const field of step.fields) {
      if (!field.payloadPath) continue;
      const value = getFieldValue(frame, field.id, step.id);
      if (value === undefined) continue;
      setPath(payload, field.payloadPath, payloadValue(field, value));
    }
  }

  payload.uid = frame.subject.uid;
  payload.name = subjectName(procedure, frame);
  return procedure.finalizePayload
    ? procedure.finalizePayload(payload, {
        subjectName: payload.name,
        nameOf: (uid: number) => names.get(uid) ?? "",
      })
    : payload;
}

/**
 * The frame's subject name: the value of the field whose payload path is
 * `name`.
 */
export function subjectName(
  procedure: ProcedureDefinition,
  frame: ProcedureFrame,
): string {
  for (const step of procedure.steps) {
    for (const field of step.fields) {
      if (field.payloadPath !== "name") continue;
      const value = getFieldValue(frame, field.id, step.id);
      if (typeof value === "string") return value.trim();
    }
  }
  return frame.subject.name;
}

/** A field value as the payload holds it. */
export function payloadValue(field: FieldSpec, value: FieldValueData): unknown {
  if (field.columns) {
    const rows = Array.isArray(value) ? value : [];
    return rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const column of field.columns ?? []) {
        const cell = (row as Record<string, unknown>)?.[column.id] ?? null;
        setPath(out, column.payloadPath ?? column.id, cellValue(column, cell));
      }
      return out;
    });
  }
  if (field.many) {
    const items = Array.isArray(value) ? value : [];
    return items
      .map((item) => cellValue(field, item))
      .filter((item) => item !== "" && item !== 0 && item !== null);
  }
  return cellValue(field, value);
}

/**
 * One value: an entity's UID, trimmed text, a cardinality as is. An empty
 * value is what the payload uses for "not picked": 0 for an entity, '' for
 * text, null for a cardinality.
 */
function cellValue(field: FieldSpec, value: unknown): unknown {
  if (isEntityRef(value)) return value.uid;
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object") return value;
  switch (field.valueType ?? inferredType(field)) {
    case "text":
      return "";
    case "cardinality":
      return null;
    default:
      return 0;
  }
}

const inferredType = (field: FieldSpec) =>
  field.sources.some((s) => s.kind !== "context") ? "entity" : "text";

/** Set `obj` at a dotted path; a numeric segment is an array index. */
export function setPath(obj: any, path: string, value: unknown): void {
  const segments = path.split(".");
  let target = obj;
  segments.forEach((segment, i) => {
    const last = i === segments.length - 1;
    const key: string | number = /^\d+$/.test(segment)
      ? Number(segment)
      : segment;
    if (last) {
      target[key] = value;
      return;
    }
    const nextIsIndex = /^\d+$/.test(segments[i + 1]);
    if (target[key] === undefined || target[key] === null) {
      target[key] = nextIsIndex ? [] : {};
    }
    target = target[key];
  });
  // An index past the end leaves holes; the payload arrays must not.
  fillHoles(obj);
}

function fillHoles(value: any): void {
  if (Array.isArray(value)) {
    const text = value.some((item) => typeof item === "string");
    for (let i = 0; i < value.length; i++) {
      if (!(i in value)) value[i] = text ? "" : 0;
      fillHoles(value[i]);
    }
  } else if (value && typeof value === "object") {
    for (const child of Object.values(value)) fillHoles(child);
  }
}
