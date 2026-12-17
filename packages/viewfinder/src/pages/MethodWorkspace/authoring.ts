import type {
  MethodAuthorPreview,
  MethodAuthorResult,
} from "@relica/websocket-contracts";

/**
 * The Methods page's side of checked authoring (#1327): Save first checks
 * (a preview: every check, nothing written), and only a passed check of
 * exactly what is on screen offers the write, sent with the preview's key.
 * Archivist re-checks at the write and refuses a stale key, so this only
 * decides what the button offers.
 */

/** A preview, and the form contents it checked. */
export interface Checked {
  body: string;
  preview: MethodAuthorPreview;
}

/** What is on screen, comparable with what was checked. */
export const bodyKey = (body: unknown): string => JSON.stringify(body);

/**
 * What Save does next:
 * - `check`: nothing checked yet, or the form changed since;
 * - `refused`: the check of what's on screen found reasons (check again
 *   after fixing them, or if something else changed);
 * - `save`: the check passed; Save writes with its key.
 */
export function nextStep(
  checked: Checked | null,
  body: string,
): "check" | "refused" | "save" {
  if (!checked || checked.body !== body) return "check";
  return checked.preview.key ? "save" : "refused";
}

/** What to tell the person after a write. */
export function outcomeNote(result: MethodAuthorResult): {
  severity: "success" | "error" | "warning";
  text: string;
  reasons: string[];
} {
  switch (result.outcome) {
    case "written":
      return { severity: "success", text: "Saved.", reasons: [] };
    case "refused":
      return {
        severity: "error",
        text: result.message,
        reasons: result.reasons,
      };
    case "uncertain":
      return { severity: "warning", text: result.message, reasons: [] };
  }
}
