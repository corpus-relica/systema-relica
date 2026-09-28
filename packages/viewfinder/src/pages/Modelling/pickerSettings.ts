// What the Modelling page's fact-search-ui picker lists for a field (#1104).
// A field restricted to a kind picks either kinds (the kind and its subtypes)
// or individuals (those classified under the kind or any of its subtypes).

export type PickerKind = "kinds" | "individuals";

export interface PickerOptions {
  picker?: PickerKind;
}

export interface PickerSettings {
  mode: "search" | "constrained" | "individuals";
  constraintUID: number | undefined;
  constraintLabel: string | undefined;
  showModeToggle: boolean;
}

const ANYTHING_UID = 730000;

export function pickerSettings(
  filter: number,
  picker: PickerKind = "kinds"
): PickerSettings {
  if (picker === "individuals") {
    // No kind, or "anything", lists every individual.
    const uid = filter || ANYTHING_UID;
    return {
      mode: "individuals",
      constraintUID: uid,
      constraintLabel:
        uid === ANYTHING_UID
          ? "all individuals"
          : `individuals of UID ${uid} and its subtypes`,
      showModeToggle: false,
    };
  }

  if (!filter || filter === ANYTHING_UID) {
    return {
      mode: "search",
      constraintUID: undefined,
      constraintLabel: undefined,
      showModeToggle: true,
    };
  }
  return {
    mode: "constrained",
    constraintUID: filter,
    constraintLabel: `UID ${filter} and its subtypes`,
    showModeToggle: false,
  };
}
