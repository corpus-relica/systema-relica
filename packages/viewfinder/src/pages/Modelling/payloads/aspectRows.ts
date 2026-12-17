import type { AspectRow } from "@relica/types";
import type { AspectValueFormValues } from "./individualAspect";
import {
  aspectValuePayload,
  emptyAspectValue,
  suggestedIndividualAspectName,
} from "./individualAspect";
import type { Uid } from "@relica/types";

/**
 * An aspect an individual form creates for its individual (Individual
 * Physical Object #1117, Individual State #1120): a new aspect individual,
 * as Individual Aspect makes one, owned by the form's individual. Its name
 * is suggested "<owner>-<kind>" until edited.
 */
export interface AspectRowFormValues {
  name: string;
  kind: Uid | null;
  kindName: string;
  value: AspectValueFormValues;
}

export const emptyAspectRow = (): AspectRowFormValues => ({
  name: "",
  kind: null,
  kindName: "",
  value: emptyAspectValue(),
});

/**
 * The aspect rows after the owner is renamed: a row whose name is still the
 * suggested one follows the new name; an edited name stays.
 */
export const renamedAspectRows = (
  rows: AspectRowFormValues[],
  before: string,
  after: string,
): AspectRowFormValues[] =>
  rows.map((row) =>
    !row.name.trim() ||
    row.name === suggestedIndividualAspectName(before, row.kindName)
      ? { ...row, name: suggestedIndividualAspectName(after, row.kindName) }
      : row,
  );

/**
 * An aspect row with a new kind: the name follows unless edited, and the
 * quality, which belonged to the old kind, is dropped (the mode stays).
 */
export const rekindedAspectRow = (
  row: AspectRowFormValues,
  ownerName: string,
  kind: { uid: Uid; name: string },
): AspectRowFormValues => ({
  name:
    !row.name.trim() ||
    row.name === suggestedIndividualAspectName(ownerName, row.kindName)
      ? suggestedIndividualAspectName(ownerName, kind.name)
      : row.name,
  kind: kind.uid,
  kindName: kind.name,
  value:
    kind.uid === row.kind
      ? row.value
      : { ...emptyAspectValue(), mode: row.value.mode },
});

/** The rows as the payload sends them: by UID; names are display only. */
export const aspectRowsPayload = (rows: AspectRowFormValues[]): AspectRow[] =>
  rows.map((row) => ({
    name: row.name,
    kind: row.kind,
    value: aspectValuePayload(row.value),
  }));
