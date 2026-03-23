import type { EntityRef } from '@relica/types';
import type { FieldValue, ProcedureFrame } from '../types/session-model.types';

const FIELD_KEY_SEPARATOR = '::';

export function makeFieldKey(stepId: string, fieldId: string): string {
  return `${stepId}${FIELD_KEY_SEPARATOR}${fieldId}`;
}

export function getFieldValue(
  frame: ProcedureFrame,
  fieldId: string,
  stepId = frame.currentStepId,
): FieldValue | undefined {
  return (
    frame.fieldValues[makeFieldKey(stepId, fieldId)] ??
    frame.fieldValues[fieldId]
  );
}

export function setFieldValue(
  frame: ProcedureFrame,
  fieldId: string,
  fieldValue: FieldValue,
  stepId = frame.currentStepId,
): void {
  frame.fieldValues[makeFieldKey(stepId, fieldId)] = fieldValue;
}

export function deleteFieldValue(
  frame: ProcedureFrame,
  fieldId: string,
  stepId = frame.currentStepId,
): void {
  delete frame.fieldValues[makeFieldKey(stepId, fieldId)];
}

export function deleteStepValues(
  frame: ProcedureFrame,
  stepIds: string[],
): void {
  if (stepIds.length === 0) {
    return;
  }

  const prefixes = stepIds.map((stepId) => `${stepId}${FIELD_KEY_SEPARATOR}`);
  for (const key of Object.keys(frame.fieldValues)) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      delete frame.fieldValues[key];
    }
  }
}

export function findLatestFieldValue(
  frame: ProcedureFrame,
  fieldId: string,
  stepIds: string[],
): FieldValue | undefined {
  for (let i = stepIds.length - 1; i >= 0; i--) {
    const value = getFieldValue(frame, fieldId, stepIds[i]);
    if (value?.value !== undefined) {
      return value;
    }
  }
  return undefined;
}

export function collectProducedFrameIdsFromFrame(
  frame: ProcedureFrame,
): string[] {
  const produced = new Set<string>();
  for (const fieldValue of Object.values(frame.fieldValues)) {
    for (const frameId of fieldValue.producedByFrameIds ?? []) {
      produced.add(frameId);
    }
  }
  return Array.from(produced);
}

export function collectPreservedDraftUids(
  frames: ProcedureFrame[],
): Set<number> {
  const uids = new Set<number>();

  for (const frame of frames) {
    maybeAddDraftUid(uids, frame.subject);
    for (const fieldValue of Object.values(frame.fieldValues)) {
      maybeAddDraftUid(uids, fieldValue.value);
    }
  }

  return uids;
}

export function scrubInvalidatedDraftRefs(
  frames: ProcedureFrame[],
  invalidatedDraftUids: Set<number>,
): void {
  if (invalidatedDraftUids.size === 0) {
    return;
  }

  for (const frame of frames) {
    if (isInvalidatedDraftRef(frame.subject, invalidatedDraftUids)) {
      frame.subject = undefined;
    }

    for (const [key, fieldValue] of Object.entries(frame.fieldValues)) {
      if (isInvalidatedDraftRef(fieldValue.value, invalidatedDraftUids)) {
        delete frame.fieldValues[key];
      }
    }
  }
}

function maybeAddDraftUid(
  uids: Set<number>,
  value: EntityRef | string | null | undefined,
): void {
  if (!value || typeof value === 'string') {
    return;
  }
  if (value.isDraft) {
    uids.add(value.uid);
  }
}

function isInvalidatedDraftRef(
  value: EntityRef | string | null | undefined,
  invalidatedDraftUids: Set<number>,
): boolean {
  return !!value &&
    typeof value !== 'string' &&
    value.isDraft &&
    invalidatedDraftUids.has(value.uid);
}
