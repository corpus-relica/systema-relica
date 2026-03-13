import { randomUUID } from 'crypto';
import type { ValidationIssue } from '@relica/types';
import type { ProcedureFrame, DraftModelSession } from '../types/session-model.types';
import type { ProcedureRegistry } from './procedure-registry';
import { evaluateCreatePatterns } from './create-pattern-evaluator';
import {
  collectPreservedDraftUids,
  collectProducedFrameIdsFromFrame,
  deleteStepValues,
  deleteFieldValue,
  findLatestFieldValue,
  getFieldValue,
  scrubInvalidatedDraftRefs,
  setFieldValue,
} from './frame-state';

// ---------------------------------------------------------------------------
// Session context — closed-over mutable state for the SCION machine
// ---------------------------------------------------------------------------

export interface SessionContext {
  frameStack: ProcedureFrame[];
  draftModel: DraftModelSession;
  procedureRegistry: ProcedureRegistry;
  lastValidationIssues: ValidationIssue[];
  /** Set to true when NEXT was rejected due to validation */
  nextRejected: boolean;
}

// ---------------------------------------------------------------------------
// SCION model factory
// ---------------------------------------------------------------------------

/**
 * Build a SCION-compatible model (SCJSON) for a modelling session.
 *
 * IMPORTANT: SCION's Statechart constructor JSON-clones plain objects,
 * which strips functions. The returned factory function must be passed
 * directly to `new Statechart(factory)` — NOT as a plain object.
 *
 * Machine topology:
 *   running → (NEXT on terminal root) → pending_commit
 *   pending_commit → COMMIT → committed (final)
 *   pending_commit → BACK  → running
 *   pending_commit → ABORT → aborted (final)
 *   running → ABORT → aborted (final)
 *
 * All other events (SET_FIELD, NEXT non-terminal, BACK, SKIP, PUSH_CHILD)
 * are targetless transitions on `running` that mutate ctx only.
 */
export function createSessionMachineFactory(ctx: SessionContext) {
  return function modelFactory() {
    return {
      states: [
        {
          id: 'running',
          transitions: [
            // --- SET_FIELD ---
            {
              event: 'SET_FIELD',
              onTransition: function (e: any) {
                const { fieldId, value } = e.data;
                const frame = activeFrame(ctx);
                const existing = getFieldValue(frame, fieldId);
                const producedByFrameIds = existing?.producedByFrameIds ?? [];
                setFieldValue(frame, fieldId, { value });
                // If overwriting a child-produced value, invalidate that child's drafts
                if (producedByFrameIds.length) {
                  invalidateFrames(ctx, producedByFrameIds);
                }
                // Clear validation so errors don't persist after fixing a field
                clearValidation(ctx);
              },
            },

            // --- NEXT (validation failure → rejected, no transition) ---
            {
              event: 'NEXT',
              cond: function () {
                const frame = activeFrame(ctx);
                const steps = ctx.procedureRegistry.getSteps(
                  frame.procedureId,
                )!;
                const step = steps.find((s) => s.id === frame.currentStepId)!;
                const issues = validateRequiredFields(frame, step);
                if (issues.length > 0) {
                  ctx.lastValidationIssues = issues;
                  frame.validationIssues = issues;
                  ctx.nextRejected = true;
                  return false; // suppress transition
                }
                return false; // fall through to next matching transition
              },
            },

            // --- NEXT → pending_commit (terminal step, root frame) ---
            {
              event: 'NEXT',
              target: 'pending_commit',
              cond: function () {
                if (ctx.nextRejected) return false;
                const frame = activeFrame(ctx);
                return isTerminalStep(ctx, frame) && ctx.frameStack.length === 1;
              },
              onTransition: function () {
                clearValidation(ctx);
                evaluateCurrentStepPatterns(ctx);
              },
            },

            // --- NEXT → RETURN (terminal step, child frame) ---
            {
              event: 'NEXT',
              // targetless — stays in running
              cond: function () {
                if (ctx.nextRejected) return false;
                const frame = activeFrame(ctx);
                return isTerminalStep(ctx, frame) && ctx.frameStack.length > 1;
              },
              onTransition: function () {
                clearValidation(ctx);
                evaluateCurrentStepPatterns(ctx);
                executeReturn(ctx);
              },
            },

            // --- NEXT → advance step (non-terminal) ---
            {
              event: 'NEXT',
              // targetless — stays in running
              cond: function () {
                if (ctx.nextRejected) return false;
                const frame = activeFrame(ctx);
                return !isTerminalStep(ctx, frame);
              },
              onTransition: function () {
                clearValidation(ctx);
                evaluateCurrentStepPatterns(ctx);
                advanceStep(ctx);
              },
            },

            // --- SKIP ---
            {
              event: 'SKIP',
              cond: function () {
                const frame = activeFrame(ctx);
                const step = currentStep(ctx, frame);
                return step.skippable === true;
              },
              onTransition: function () {
                clearValidation(ctx);
                advanceStep(ctx);
              },
            },

            // --- PUSH_CHILD ---
            {
              event: 'PUSH_CHILD',
              onTransition: function (e: any) {
                const { fieldId, procedureId, seedContext } = e.data;
                const childSteps = ctx.procedureRegistry.getSteps(procedureId);
                if (!childSteps || childSteps.length === 0) {
                  throw new Error(
                    `Unknown child procedure: ${procedureId}`,
                  );
                }
                const parentFrame = activeFrame(ctx);
                const childFrameId = randomId();
                const childFrame: ProcedureFrame = {
                  frameId: childFrameId,
                  procedureId,
                  currentStepId: childSteps[0].id,
                  fieldValues: {},
                  validationIssues: [],
                  parentReturn: {
                    parentFrameId: parentFrame.frameId,
                    returnTargetFieldId: fieldId,
                  },
                  // Propagate subject: seedContext overrides, else inherit parent
                  subject: (seedContext?.subject as
                    | import('@relica/types').EntityRef
                    | undefined) ?? parentFrame.subject,
                  // Record invocation context for scoped semantic queries
                  invocation: {
                    invokedFromFieldId: fieldId,
                    parentSubject: parentFrame.subject,
                  },
                };
                // Seed context if provided
                if (seedContext) {
                  for (const [k, v] of Object.entries(seedContext)) {
                    if (k === 'subject') continue; // handled above
                    setFieldValue(childFrame, k, {
                      value: v as any,
                    });
                  }
                }
                // Resolve seedFields from child-procedure source spec
                const parentStep = currentStep(ctx, parentFrame);
                const parentFieldSpec = parentStep.fields.find(
                  (f) => f.id === fieldId,
                );
                const childProcSource = parentFieldSpec?.sources.find(
                  (s) =>
                    s.kind === 'child-procedure' &&
                    s.procedureId === procedureId,
                );
                if (
                  childProcSource &&
                  'seedFields' in childProcSource &&
                  childProcSource.seedFields
                ) {
                  for (const [targetFieldId, spec] of Object.entries(
                    childProcSource.seedFields,
                  )) {
                    if (spec.source === 'ancestor') {
                      // Walk frame stack bottom-up to find ancestor with this field
                      for (let i = ctx.frameStack.length - 1; i >= 0; i--) {
                        const ancestorSteps = ctx.procedureRegistry
                          .getSteps(ctx.frameStack[i].procedureId)!
                          .map((step) => step.id);
                        const ancestorFv = findLatestFieldValue(
                          ctx.frameStack[i],
                          spec.fieldId,
                          ancestorSteps,
                        );
                        if (ancestorFv?.value != null) {
                          setFieldValue(childFrame, targetFieldId, {
                            value: ancestorFv.value,
                          });
                          break;
                        }
                      }
                    }
                  }
                }
                ctx.frameStack.push(childFrame);
              },
            },

            // --- BACK (first step of child → pop/discard) ---
            {
              event: 'BACK',
              cond: function () {
                const frame = activeFrame(ctx);
                return ctx.frameStack.length > 1 && isFirstStep(ctx, frame);
              },
              onTransition: function () {
                clearValidation(ctx);
                const childFrame = ctx.frameStack.pop()!;
                invalidateFrames(ctx, [
                  childFrame.frameId,
                  ...collectProducedFrameIdsFromFrame(childFrame),
                ]);
                // Clear the parent's field if it was produced by this child
                const parentFrame = activeFrame(ctx);
                if (childFrame.parentReturn) {
                  const fieldId =
                    childFrame.parentReturn.returnTargetFieldId;
                  const fv = getFieldValue(parentFrame, fieldId);
                  if (fv?.producedByFrameIds?.includes(childFrame.frameId)) {
                    deleteFieldValue(parentFrame, fieldId);
                  }
                }
              },
            },

            // --- BACK (first step of root → no-op) ---
            {
              event: 'BACK',
              cond: function () {
                const frame = activeFrame(ctx);
                return ctx.frameStack.length === 1 && isFirstStep(ctx, frame);
              },
              // no-op: guard matches but does nothing
              onTransition: function () {
                /* no-op */
              },
            },

            // --- BACK (retreat step within frame) ---
            {
              event: 'BACK',
              cond: function () {
                const frame = activeFrame(ctx);
                return !isFirstStep(ctx, frame);
              },
              onTransition: function () {
                clearValidation(ctx);
                retreatStep(ctx);
              },
            },

            // --- ABORT from running ---
            {
              event: 'ABORT',
              target: 'aborted',
            },
          ],
        },

        // --- pending_commit state ---
        {
          id: 'pending_commit',
          transitions: [
            { event: 'COMMIT', target: 'committed' },
            {
              event: 'BACK',
              target: 'running',
              onTransition: function () {
                // Return to the last step — frameStack is untouched
              },
            },
            { event: 'ABORT', target: 'aborted' },
          ],
        },

        // --- terminal states ---
        { id: 'committed', $type: 'final' },
        { id: 'aborted', $type: 'final' },
      ],
    };
  };
}

// ---------------------------------------------------------------------------
// Helpers (closed over ctx)
// ---------------------------------------------------------------------------

function activeFrame(ctx: SessionContext): ProcedureFrame {
  return ctx.frameStack[ctx.frameStack.length - 1];
}

function currentStep(ctx: SessionContext, frame: ProcedureFrame) {
  const steps = ctx.procedureRegistry.getSteps(frame.procedureId)!;
  return steps.find((s) => s.id === frame.currentStepId)!;
}

function stepIndex(ctx: SessionContext, frame: ProcedureFrame): number {
  const steps = ctx.procedureRegistry.getSteps(frame.procedureId)!;
  return steps.findIndex((s) => s.id === frame.currentStepId);
}

function isTerminalStep(ctx: SessionContext, frame: ProcedureFrame): boolean {
  const steps = ctx.procedureRegistry.getSteps(frame.procedureId)!;
  const idx = steps.findIndex((s) => s.id === frame.currentStepId);
  const step = steps[idx];
  // Explicit terminal flag, or last step in the array
  return step.terminal === true || idx === steps.length - 1;
}

function isFirstStep(ctx: SessionContext, frame: ProcedureFrame): boolean {
  return stepIndex(ctx, frame) === 0;
}

function evaluateCurrentStepPatterns(ctx: SessionContext): void {
  const frame = activeFrame(ctx);
  const step = currentStep(ctx, frame);
  evaluateCreatePatterns(step, frame, ctx.draftModel);
}

function advanceStep(ctx: SessionContext): void {
  const frame = activeFrame(ctx);
  const steps = ctx.procedureRegistry.getSteps(frame.procedureId)!;
  const idx = stepIndex(ctx, frame);
  if (idx < steps.length - 1) {
    frame.currentStepId = steps[idx + 1].id;
  }
}

function retreatStep(ctx: SessionContext): void {
  const frame = activeFrame(ctx);
  const steps = ctx.procedureRegistry.getSteps(frame.procedureId)!;
  const idx = stepIndex(ctx, frame);
  if (idx > 0) {
    // Invalidate child-produced field values from the current step onward
    invalidateChildProducedFields(ctx, frame, idx);
    // Remove draft facts/entities produced by the target step and all later steps.
    // The target step (idx-1) is included because its facts were created on the
    // previous NEXT and will be re-evaluated when NEXT is pressed again.
    const stepsToInvalidate = steps.slice(idx - 1).map((s) => s.id);
    deleteStepValues(
      frame,
      steps.slice(idx).map((step) => step.id),
    );
    ctx.draftModel.invalidateSteps(
      frame.frameId,
      stepsToInvalidate,
      collectPreservedDraftUids(ctx.frameStack),
    );
    frame.currentStepId = steps[idx - 1].id;
  }
}

function invalidateChildProducedFields(
  ctx: SessionContext,
  frame: ProcedureFrame,
  fromStepIdx: number,
): void {
  const steps = ctx.procedureRegistry.getSteps(frame.procedureId)!;
  for (let i = fromStepIdx; i < steps.length; i++) {
    for (const field of steps[i].fields) {
      const fv = getFieldValue(frame, field.id, steps[i].id);
      if (fv?.producedByFrameIds?.length) {
        deleteFieldValue(frame, field.id, steps[i].id);
        invalidateFrames(ctx, fv.producedByFrameIds);
      }
    }
  }
}

function executeReturn(ctx: SessionContext): void {
  const childFrame = ctx.frameStack.pop()!;
  const parentFrame = activeFrame(ctx);
  if (!childFrame.parentReturn) return;

  const { returnTargetFieldId } = childFrame.parentReturn;

  // Find the child procedure's return field from the parent's field spec
  // The child's "return value" is the entity it defined — look for it in the child's fieldValues
  // Convention: the PushChildEvent specified which parent field receives the result,
  // and the child-procedure source spec has a returnField indicating which child field to read
  const parentStep = currentStep(ctx, parentFrame);
  const parentFieldSpec = parentStep.fields.find(
    (f) => f.id === returnTargetFieldId,
  );
  const childSource = parentFieldSpec?.sources.find(
    (s) => s.kind === 'child-procedure',
  );

  let returnValue: import('@relica/types').EntityRef | string | null = null;
  if (childSource && 'returnField' in childSource) {
    const childStepIds = ctx.procedureRegistry
      .getSteps(childFrame.procedureId)!
      .map((step) => step.id);
    const childFieldValue = findLatestFieldValue(
      childFrame,
      childSource.returnField,
      childStepIds,
    );
    if (childFieldValue) {
      returnValue = childFieldValue.value;
    }
  }

  if (returnValue == null || returnValue === '') {
    return;
  }

  setFieldValue(parentFrame, returnTargetFieldId, {
    value: returnValue,
    producedByFrameIds: [
      childFrame.frameId,
      ...collectProducedFrameIdsFromFrame(childFrame),
    ],
  });
}

function validateRequiredFields(
  frame: ProcedureFrame,
  step: { fields: Array<{ id: string; label: string; required: boolean }> },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const field of step.fields) {
    if (!field.required) continue;
    const fv = getFieldValue(frame, field.id);
    const isMissing =
      !fv ||
      fv.value === null ||
      fv.value === undefined ||
      (typeof fv.value === 'string' && fv.value.trim() === '');
    if (isMissing) {
      issues.push({
        severity: 'error',
        fieldId: field.id,
        code: 'REQUIRED_FIELD_MISSING',
        message: `${field.label} is required`,
      });
    }
  }
  return issues;
}

function clearValidation(ctx: SessionContext): void {
  ctx.lastValidationIssues = [];
  ctx.nextRejected = false;
  activeFrame(ctx).validationIssues = [];
}

function randomId(): string {
  try {
    return randomUUID();
  } catch {
    return `frame-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function invalidateFrames(
  ctx: SessionContext,
  frameIds: string[],
): void {
  const frameIdSet = new Set(frameIds);
  if (isAnyFrameStillReferenced(ctx, frameIdSet)) {
    return;
  }

  const invalidatedDraftUids = new Set<number>();

  for (const frameId of frameIdSet) {
    const removedUids = ctx.draftModel.invalidateFrame(frameId);
    for (const uid of removedUids) {
      invalidatedDraftUids.add(uid);
    }
  }

  if (invalidatedDraftUids.size > 0) {
    scrubInvalidatedDraftRefs(ctx.frameStack, invalidatedDraftUids);
  }
}

function isAnyFrameStillReferenced(
  ctx: SessionContext,
  frameIds: Set<string>,
): boolean {
  const ownersByUid = new Map(
    ctx.draftModel.draftEntities.map((entity) => [entity.uid, entity.createdByFrameId]),
  );

  for (const frame of ctx.frameStack) {
    if (isReferencedFrame(frame.subject, ownersByUid, frameIds)) {
      return true;
    }

    for (const fieldValue of Object.values(frame.fieldValues)) {
      if (isReferencedFrame(fieldValue.value, ownersByUid, frameIds)) {
        return true;
      }
    }
  }

  return false;
}

function isReferencedFrame(
  value: import('@relica/types').EntityRef | string | null | undefined,
  ownersByUid: Map<number, string>,
  frameIds: Set<string>,
): boolean {
  if (!value || typeof value === 'string' || !value.isDraft) {
    return false;
  }

  const ownerFrameId = ownersByUid.get(value.uid);
  return ownerFrameId != null && frameIds.has(ownerFrameId);
}
