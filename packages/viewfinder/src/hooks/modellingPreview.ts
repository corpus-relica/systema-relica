import type {
  FactValidationError,
  PreviewFactCheck,
} from "@relica/websocket-contracts";
import { describeBatchRejection } from "../utils/batchRejection";

/**
 * Pure pieces of the Modelling preview/submit gate (#1105), kept apart from
 * the hook so they can be tested without a renderer.
 */

/** Typing settles for this long before a preview is requested. */
export const PREVIEW_DEBOUNCE_MS = 400;

/**
 * A preview as it was staged: the facts a submit would write, the model they
 * were generated from (as a key), and Archivist's verdict on them.
 */
export interface StagedPreview {
  seq: number;
  key: string;
  facts: any[];
  factCheck?: PreviewFactCheck;
}

/**
 * A stable serialisation of the model sent to Clarity2: object keys sorted,
 * so the same form values always give the same key.
 */
export function modelKey(model: unknown): string {
  return JSON.stringify(model, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((k) => [k, value[k]])
        )
      : value
  );
}

/** Archivist's rejections, keyed by the index of the fact in the preview. */
export function rejectionsOf(
  factCheck?: PreviewFactCheck
): Map<number, FactValidationError> {
  const rejections = new Map<number, FactValidationError>();
  if (factCheck?.status !== "checked") return rejections;
  for (const error of factCheck.validationErrors ?? []) {
    if (!rejections.has(error.index)) rejections.set(error.index, error);
  }
  return rejections;
}

export interface SubmitGate {
  ok: boolean;
  reason?: string;
}

/**
 * Whether Submit writes exactly what is on screen: nothing is waiting on a
 * preview, the staged preview was made from the current values, and
 * Archivist doesn't reject it. An unavailable check doesn't block: Archivist
 * still decides at submit.
 */
export function submitGate(state: {
  currentKey: string | null;
  pending: boolean;
  staged: StagedPreview | null;
  isSubmitting?: boolean;
}): SubmitGate {
  const { currentKey, pending, staged, isSubmitting } = state;
  if (isSubmitting) return { ok: false, reason: "Submitting…" };
  if (currentKey === null) {
    return { ok: false, reason: "The form can't be previewed yet" };
  }
  if (pending || !staged || staged.key !== currentKey) {
    return { ok: false, reason: "Waiting for the preview of these values" };
  }
  if (staged.facts.length === 0) {
    return { ok: false, reason: "The preview has no facts to write" };
  }
  const check = staged.factCheck;
  if (check?.status === "checked" && check.valid === false) {
    const rejected = rejectionsOf(check).size;
    return {
      ok: false,
      reason:
        rejected > 0
          ? `Archivist rejects ${rejected} of these facts`
          : `Archivist rejects these facts: ${
              check.message ?? "no reason given"
            }`,
    };
  }
  return { ok: true };
}

/** The key a preview row carries its index under (a copy; never persisted). */
export const PREVIEW_INDEX = "__previewIndex";

/**
 * What to say about Archivist's check next to the preview: each rejected fact
 * with its reason, the validator's own failure, or that it couldn't run.
 * Nothing when it accepted.
 */
export function factCheckNote(
  factCheck?: PreviewFactCheck
): { severity: "error" | "info"; text: string } | null {
  if (!factCheck) return null;
  if (factCheck.status === "unavailable") {
    return {
      severity: "info",
      text: "Archivist couldn't check these facts; it will check them on submit.",
    };
  }
  if (factCheck.valid !== false) return null;
  const errors = Array.from(rejectionsOf(factCheck).values());
  return {
    severity: "error",
    // One line per rejected fact, as a rejected submit reads (#1101).
    text:
      errors.length > 0
        ? describeBatchRejection({
            message: `Archivist rejects ${errors.length} of these facts (marked in red):`,
            validationErrors: errors,
          })
        : `Archivist rejects these facts: ${
            factCheck.message ?? "no reason given"
          }`,
  };
}
