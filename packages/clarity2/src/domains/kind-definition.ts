import { Uid } from "@relica/types";
/**
 * What the kind forms' writers share when they write a kind's definition
 * (#1110, #1111; docs/dev/modelling-expressions.md).
 */

/** Temporary UIDs run from 1 to 99 (#1263); Archivist allocates real ones at Submit. */
export { MAX_TEMP_UID } from "@relica/types";

export type Named = { uid: Uid; name: string };
export type Relation = { uid: Uid; phrase: string };

/** "a" or "an" before a name, as the library's full definitions have it. */
export const article = (name: string) => (/^[aeiou]/i.test(name) ? "an" : "a");

/**
 * The library stores a definition in two parts (#1110): the discriminator
 * clause ("that …") as the partial definition, and "is a <supertype> " + the
 * clause as the full one. For a value, the "supertype" is the aspect kind it
 * qualifies ("is a colour that …").
 */
export const definitionOf = (supertypeName: string, clause: string) => {
  const partial = clause.trim();
  return {
    partial_definition: partial,
    full_definition: partial
      ? `is ${article(supertypeName)} ${supertypeName} ${partial}`
      : "",
  };
};
