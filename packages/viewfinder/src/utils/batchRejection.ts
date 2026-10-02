import type { FactValidationError } from "@relica/websocket-contracts";

/**
 * Archivist answers a rejected fact:submitBatch, and the preview's dry run
 * (fact:validateBatch), as data: `{message, validationErrors}` (#1101, #1105).
 * One line per rejected fact; with no per-fact errors (the validator itself
 * threw), Archivist's message is the reason. Clarity2's
 * `describeBatchRejection` formats the same rejections the same way.
 */
export function describeBatchRejection(answer: {
  message?: string;
  validationErrors?: FactValidationError[];
}): string {
  const errors = answer.validationErrors ?? [];
  if (errors.length === 0) {
    return answer.message || "Archivist rejected the batch";
  }
  return [
    answer.message || "Batch validation failed",
    ...errors.map((e) => {
      const lh = e.lh_object_name || e.lh_object_uid;
      const rel = e.rel_type_name || e.rel_type_uid;
      const rh = e.rh_object_name || e.rh_object_uid;
      return `fact ${e.index + 1} (${lh} / ${rel} / ${rh}): ${e.message}`;
    }),
  ].join("\n");
}
