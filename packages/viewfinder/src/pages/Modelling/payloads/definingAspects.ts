import type { Uid } from "@relica/types";
import type { DefiningAspect } from "@relica/types";
import { article } from "./definitions";

/**
 * A defining aspect as the kind forms edit it (#1110, #1114, #1115, #1116):
 * the aspect kind and its value, with their names for display, and the name
 * of the kind's own aspect ("colour of a red car"). An empty name means the
 * suggested one. `newValue` is a value the form adds to the aspect kind
 * instead of picking one.
 */
export interface DefiningAspectRow {
  aspect: Uid | null;
  aspectName: string;
  value: Uid | null;
  valueName: string;
  name: string;
  newValue: { name: string; definition: string } | null;
}

/** The suggested name of a kind's own aspect: "colour of a red car". */
export const suggestedAspectName = (aspectName: string, kindName: string) =>
  aspectName.trim() && kindName.trim()
    ? `${aspectName.trim()} of ${article(kindName.trim())} ${kindName.trim()}`
    : "";

/** The rows as the payload carries them: by UID, each with its name. */
export const definingAspectsPayload = (
  rows: DefiningAspectRow[],
  kindName: string,
): DefiningAspect[] =>
  rows.map((row) => ({
    name: row.name.trim() || suggestedAspectName(row.aspectName, kindName),
    aspect: row.aspect,
    value: row.value,
    newValue: row.newValue
      ? { name: row.newValue.name, definition: row.newValue.definition }
      : null,
  }));
