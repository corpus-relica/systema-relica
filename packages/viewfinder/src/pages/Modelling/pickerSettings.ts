// What the Modelling page's fact-search-ui picker lists for a field (#1104).
// A field restricted to a kind picks either kinds (the kind and its subtypes)
// or individuals (those classified under the kind or any of its subtypes),
// or values (the kind's values, 1726, and its subtypes'; #1209).

export type PickerKind = "kinds" | "individuals" | "values";

export interface PickerOptions {
  picker?: PickerKind;
  /** Kinds left out, with their subtypes (#1122). */
  exclude?: number[];
  /** Leave the kind's values (1726) out of a kinds picker (#1123). */
  withoutValues?: boolean;
}

// fact-search-ui's props are inferred from its JS, so every key is sent,
// even when undefined.
export interface PickerSettings {
  mode: "search" | "constrained" | "individuals" | "values";
  constraintUID: number | undefined;
  constraintExclude: number[] | undefined;
  constraintWithoutValues: boolean | undefined;
  constraintLabel: string | undefined;
  showModeToggle: boolean;
}

const ANYTHING_UID = 730000;

/**
 * The aspects that have their own forms, left out of a picker of aspect
 * kinds (#1122): kinds of information (Qualify Information, Define Kind of
 * Information) and roles (Define Kind of Role; a role has no values).
 */
export const INFORMATION_AND_ROLES = [970002, 160170];

export function pickerSettings(
  filter: number,
  picker: PickerKind = "kinds",
  exclude: number[] = [],
  withoutValues = false,
): PickerSettings {
  const constraintExclude = exclude.length ? exclude : undefined;
  const without = !constraintExclude
    ? ""
    : constraintExclude.length === 1
      ? `, except UID ${constraintExclude[0]} and its subtypes`
      : `, except UIDs ${constraintExclude.join(", ")} and their subtypes`;

  if (picker === "individuals") {
    // No kind, or "anything", lists every individual.
    const uid = filter || ANYTHING_UID;
    return {
      mode: "individuals",
      constraintUID: uid,
      constraintExclude,
      constraintWithoutValues: undefined,
      constraintLabel:
        uid === ANYTHING_UID && !constraintExclude
          ? "all individuals"
          : `individuals of UID ${uid} and its subtypes${without}`,
      showModeToggle: false,
    };
  }

  if (picker === "values") {
    // search:hybrid's `valuesOf` takes a kind, no exclusions. No kind, or
    // "anything", lists every value.
    const uid = filter || ANYTHING_UID;
    return {
      mode: "values",
      constraintUID: uid,
      constraintExclude: undefined,
      constraintWithoutValues: undefined,
      constraintLabel:
        uid === ANYTHING_UID
          ? "all values"
          : `values of UID ${uid} and its subtypes`,
      showModeToggle: false,
    };
  }

  if (!filter || filter === ANYTHING_UID) {
    return {
      mode: "search",
      constraintUID: undefined,
      constraintExclude: undefined,
      constraintWithoutValues: undefined,
      constraintLabel: undefined,
      showModeToggle: true,
    };
  }
  return {
    mode: "constrained",
    constraintUID: filter,
    constraintExclude,
    constraintWithoutValues: withoutValues || undefined,
    constraintLabel: `UID ${filter} and its subtypes${without}${
      withoutValues ? ", without values" : ""
    }`,
    showModeToggle: false,
  };
}
