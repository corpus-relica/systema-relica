import { createHash } from "crypto";
import type {
  FactValidationError,
  ModelPreview,
  SubmitModelResult,
} from "@relica/websocket-contracts";
import { describeBatchRejection } from "../foundation/core/archivist/archivist.service";

/**
 * Why a write would be refused (#1261). Single-form submit and session
 * commit (#1163) both ask this, so they refuse for the same reasons, before
 * anything is written:
 * - `invalid`: the payload's own checks failed (`reasons` are their errors);
 * - `empty`: there is nothing to write;
 * - `rejected`: Archivist's dry run (#1105) rejects a fact (`reasons` are
 *   `describeBatchRejection`'s lines, as a rejected Submit gives them).
 * A dry run that couldn't run (`unavailable`) refuses nothing: Archivist
 * checks the batch again when it is written.
 */
export interface Refusal {
  kind: "invalid" | "empty" | "rejected";
  reasons: string[];
}

export interface GateInput {
  errors: string[];
  facts: unknown[];
  factCheck?: {
    status: "checked" | "unavailable";
    valid?: boolean;
    message?: string;
    validationErrors?: FactValidationError[];
  };
}

export function refusalOf({
  errors,
  facts,
  factCheck,
}: GateInput): Refusal | null {
  if (errors.length) return { kind: "invalid", reasons: errors };
  if (!facts.length) {
    return { kind: "empty", reasons: ["There is nothing to write"] };
  }
  if (factCheck?.status === "checked" && factCheck.valid === false) {
    return {
      kind: "rejected",
      reasons: describeBatchRejection(factCheck).split("\n"),
    };
  }
  return null;
}

/**
 * A preview's key (#1261): a hash of the facts it would write, object keys
 * sorted. Writers number new things from the payload and read names from
 * the graph, so the key changes when the payload does and when the graph
 * changes what would be written (a renamed thing).
 */
export function factsKey(facts: unknown[]): string {
  return createHash("sha256").update(stableJson(facts)).digest("hex");
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** A refused submit (#1261): nothing was written, `reasons` say why. */
export function refused(
  reasons: string[],
  preview?: ModelPreview,
): SubmitModelResult {
  return {
    success: false,
    outcome: "refused",
    message: ["Nothing was written:", ...reasons].join("\n"),
    reasons,
    ...(preview ? { preview } : {}),
  };
}
