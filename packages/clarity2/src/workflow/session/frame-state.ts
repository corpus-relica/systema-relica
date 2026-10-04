import type {
  EntityRef,
  FieldSpec,
  FieldValueData,
  StepSpec,
} from "@relica/types";
import type { ProcedureFrame } from "../types/session-model.types";

/**
 * Field values of a frame, keyed by step and field: field ids repeat across
 * steps (#1161), so a value always belongs to the step it was set on.
 */
const SEPARATOR = "::";

export const fieldKey = (stepId: string, fieldId: string) =>
  `${stepId}${SEPARATOR}${fieldId}`;

export function getFieldValue(
  frame: ProcedureFrame,
  fieldId: string,
  stepId = frame.currentStepId,
): FieldValueData | undefined {
  return frame.fieldValues[fieldKey(stepId, fieldId)]?.value;
}

export function setFieldValue(
  frame: ProcedureFrame,
  fieldId: string,
  value: FieldValueData,
  stepId = frame.currentStepId,
): void {
  frame.fieldValues[fieldKey(stepId, fieldId)] = { value };
}

export function deleteStepValues(frame: ProcedureFrame, stepId: string): void {
  const prefix = `${stepId}${SEPARATOR}`;
  for (const key of Object.keys(frame.fieldValues)) {
    if (key.startsWith(prefix)) delete frame.fieldValues[key];
  }
}

/** The empty value of a field: [] for a list, null for one value. */
export const emptyValue = (field: FieldSpec): FieldValueData =>
  field.many || field.columns ? [] : null;

/** Is an entity reference (rather than text, a cardinality or null). */
export const isEntityRef = (value: unknown): value is EntityRef =>
  !!value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  typeof (value as EntityRef).uid === "number" &&
  typeof (value as EntityRef).name === "string";

/** Is this value empty for a required-field check? */
export function isEmptyValue(value: FieldValueData | undefined): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  if (isEntityRef(value)) return !value.uid;
  return false;
}

/** Every entity reference in a value, rows and lists included. */
export function entityRefsIn(value: unknown): EntityRef[] {
  if (isEntityRef(value)) return [value];
  if (Array.isArray(value)) return value.flatMap(entityRefsIn);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(entityRefsIn);
  }
  return [];
}

/** The field of a step, or undefined. */
export const fieldOf = (step: StepSpec, fieldId: string) =>
  step.fields.find((field) => field.id === fieldId);
