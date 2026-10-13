import type {
  FactValidationError,
  ModelValidationSummary,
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
 * were generated from (as a key), Archivist's verdict on them, and, for a
 * form with a shared payload, Clarity2's verdict on the model (#1110).
 */
export interface StagedPreview {
  seq: number;
  key: string;
  facts: any[];
  factCheck?: PreviewFactCheck;
  validation?: ModelValidationSummary;
  /** Clarity2's key of `facts`, sent with Submit (#1261). */
  previewKey?: string;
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
            .map((k) => [k, value[k]]),
        )
      : value,
  );
}

/** Archivist's rejections, keyed by the index of the fact in the preview. */
export function rejectionsOf(
  factCheck?: PreviewFactCheck,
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
 * preview, the staged preview was made from the current values, Clarity2
 * finds nothing to fix in the model, and Archivist doesn't reject it. An
 * unavailable check doesn't block: Archivist still decides at submit.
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
  if (staged.validation?.valid === false) {
    const count = staged.validation.errors?.length ?? 0;
    return {
      ok: false,
      reason:
        count === 0
          ? "Clarity2 doesn't accept these values"
          : count === 1
            ? "The form has 1 thing to fix"
            : `The form has ${count} things to fix`,
    };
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
 * Whether a preview fact's UID is a new entity's temporary UID, 1–99
 * (Clarity2's `MAX_TEMP_UID`; Archivist treats the same range as
 * temporary). Any other UID names an entity that already exists.
 */
export const isNewUid = (uid: unknown): boolean => {
  const n = Number(uid);
  return Number.isInteger(n) && n >= 1 && n <= 99;
};

/** A point a new period begins or ends at that already exists (#1126). */
export interface ExistingPoint {
  uid: number;
  name: string;
}

/**
 * The existing points a new period in the preview begins at (1384) and
 * terminates at (1281): the methods and the forms reuse a visible point at
 * the same time instead of making another. Null where the point is new.
 */
export function existingPeriodPoints(facts: any[]): {
  start: ExistingPoint | null;
  end: ExistingPoint | null;
} {
  const pointOf = (rel: number): ExistingPoint | null => {
    const fact = facts.find(
      (f) => Number(f.rel_type_uid) === rel && isNewUid(f.lh_object_uid),
    );
    return fact && !isNewUid(fact.rh_object_uid)
      ? { uid: Number(fact.rh_object_uid), name: fact.rh_object_name }
      : null;
  };
  return { start: pointOf(1384), end: pointOf(1281) };
}

/**
 * What to say about Archivist's check next to the preview: each rejected fact
 * with its reason, the validator's own failure, or that it couldn't run.
 * Nothing when it accepted.
 */
export function factCheckNote(
  factCheck?: PreviewFactCheck,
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

/**
 * What Clarity2 says to fix before Submit (#1110), one line each. Nothing
 * when the model passes.
 */
export function validationNote(
  validation?: ModelValidationSummary,
): { severity: "error"; text: string } | null {
  if (!validation || validation.valid !== false) return null;
  const errors = validation.errors ?? [];
  return {
    severity: "error",
    text: errors.length
      ? ["Before submitting:", ...errors.map((e) => `• ${e}`)].join("\n")
      : "Clarity2 doesn't accept these values.",
  };
}

/**
 * What Clarity2 suggests without refusing (#1113), one line each, e.g. a
 * relation with no reading phrase. It never holds Submit back.
 */
export function validationWarningNote(
  validation?: ModelValidationSummary,
): { severity: "warning"; text: string } | null {
  const warnings = validation?.warnings ?? [];
  if (!warnings.length) return null;
  return {
    severity: "warning",
    text: ["Not required, but:", ...warnings.map((w) => `• ${w}`)].join("\n"),
  };
}

/**
 * A fact's fields beyond its triple, in the order the details list them.
 * Only the ones a row fills in are shown (#1110).
 */
const DETAIL_FIELDS: Array<[string, string]> = [
  ["partial_definition", "Definition"],
  ["full_definition", "Full definition"],
  ["lh_cardinalities", "Left-hand cardinality"],
  ["rh_cardinalities", "Right-hand cardinality"],
  ["lh_role_name", "Left-hand role"],
  ["rh_role_name", "Right-hand role"],
  ["uom_name", "Unit"],
  ["collection_name", "Collection"],
  ["approval_status", "Status"],
  ["author", "Author"],
  ["effective_from", "Effective from"],
  ["latest_update", "Updated"],
  ["reference", "Reference"],
  ["remarks", "Remarks"],
];

const filled = (value: unknown) =>
  value !== undefined && value !== null && String(value).trim() !== "";

/** The row's filled-in fields beyond its triple, as label/value pairs. */
export function detailsOf(row: any): Array<[string, string]> {
  return DETAIL_FIELDS.filter(([field]) => filled(row?.[field])).map(
    ([field, label]) => [label, String(row[field])],
  );
}
