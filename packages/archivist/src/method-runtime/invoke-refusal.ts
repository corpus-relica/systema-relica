import type { DryRunValidation } from "@relica/websocket-contracts";

/**
 * A real method invoke writes only what Submit would accept (#1266): its
 * created facts go through Submit's own check (FactService.checkBatch, via
 * MethodRuntimeService.verdictOf) before the COMMIT, and a failing verdict
 * rolls the whole invoke back. The reasons ride in the error's message,
 * because Portal answers an invoke error with its message alone (REST 422).
 */
export const METHOD_WRITES_REFUSED =
  "Submit's check refuses what this method would write. Nothing was written.";

/** How many facts' reasons the message lists before "and N more". */
export const REFUSAL_REASONS_SHOWN = 10;

export class MethodWritesRefused extends Error {
  constructor(readonly validation: DryRunValidation) {
    super(refusalMessage(validation));
    this.name = "MethodWritesRefused";
  }
}

/**
 * The headline, then one line per refused fact (the first 10). A line names
 * the fact by its triple, not its UID: the invoke is rolled back, so the
 * UID never exists.
 */
export function refusalMessage(validation: DryRunValidation): string {
  const errors = validation.validationErrors ?? [];
  if (errors.length === 0) {
    // The check itself failed: its message is the reason.
    return [METHOD_WRITES_REFUSED, validation.message]
      .filter(Boolean)
      .join("\n");
  }
  const lines = errors.slice(0, REFUSAL_REASONS_SHOWN).map((e) => {
    const lh = e.lh_object_name || e.lh_object_uid;
    const rel = e.rel_type_name || e.rel_type_uid;
    const rh = e.rh_object_name || e.rh_object_uid;
    return `${lh} / ${rel} / ${rh}: ${e.message}`;
  });
  const more = errors.length - REFUSAL_REASONS_SHOWN;
  if (more > 0) lines.push(`and ${more} more`);
  return [METHOD_WRITES_REFUSED, ...lines].join("\n");
}
