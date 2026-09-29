/**
 * Compile-time checks for the Modelling payloads (#1106). They run with
 * `yarn workspace @relica/types type-check` (tsc --noEmit); the build
 * excludes this directory. Each `@ts-expect-error` line must fail to
 * compile: if it ever compiles, tsc reports the unused directive.
 */
import type { ModellingPayload, PayloadOf } from "..";

const valid: PayloadOf<"kind-of-aspect"> = {
  modelType: "kind-of-aspect",
  uid: 1,
  name: "hue",
  nature: "kind",
  category: "aspect",
  type: "standard",
  definitions: ["a colour attribute"],
  supertypes: [790229],
  supertypeNames: ["aspect"],
  alt_names: { synonyms: [], abbrevs: [], codes: [], inverses: [] },
  meta: { collection: { uid: 1000000000, name: "Marc's Facts" } },
};

const { definitions: _definitions, ...withoutDefinitions } = valid;

// A mapper that leaves a field out:
// @ts-expect-error `definitions` is missing
export const missing: PayloadOf<"kind-of-aspect"> = withoutDefinitions;

// A mapper that sends a field the payload doesn't have:
export const unknownKey: PayloadOf<"kind-of-aspect"> = {
  ...valid,
  // @ts-expect-error `definition` is not a field (the payload has `definitions`)
  definition: ["x"],
};

// A mapper that sends the wrong type:
export const wrongType: PayloadOf<"kind-of-aspect"> = {
  ...valid,
  // @ts-expect-error `supertypes` holds UIDs, not strings
  supertypes: ["790229"],
};

// A writer that reads a field the payload doesn't have:
// @ts-expect-error `definition` is not a field
export const readsUnknown = (p: PayloadOf<"kind-of-aspect">) => p.definition;

// The collection travels in `meta` only:
export const topLevelCollection = (p: PayloadOf<"kind-of-aspect">) =>
  // @ts-expect-error there is no top-level `collection`
  p.collection;

// A model type without a schema:
// @ts-expect-error "kind-of-nothing" is not an adopted model type
export type Nope = PayloadOf<"kind-of-nothing">;

// The union narrows on `modelType`:
export const definitionsOf = (p: ModellingPayload): string[] =>
  p.modelType === "kind-of-aspect" ? p.definitions : [];
