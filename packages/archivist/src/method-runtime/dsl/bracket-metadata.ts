/**
 * The bracket metadata keys a fact step may carry (`$a > rel > $b [key=$v]`),
 * read by the interpreter's `applyBracketMetadata`. An unknown key is skipped
 * there without a word, so authoring refuses one (#1327, `lintMethodDSL`);
 * a new key goes here, where both read it.
 */

/**
 * Known bracket metadata keys that expand to uid/name pairs on the fact.
 * The interpreter splits a resolved ref (uid + name) into two fields.
 */
export const PAIR_METADATA_KEYS: Record<
  string,
  { uidField: string; nameField: string }
> = {
  uom: { uidField: "uom_uid", nameField: "uom_name" },
  lhRole: { uidField: "lh_role_uid", nameField: "lh_role_name" },
  rhRole: { uidField: "rh_role_uid", nameField: "rh_role_name" },
  collection: { uidField: "collection_uid", nameField: "collection_name" },
  // The fact's language (#1269): a name in another language is written with
  // its language set, as the library writes translations (#1194). Absent →
  // FactService's English 910036.
  language: { uidField: "language_uid", nameField: "language" },
};

/**
 * Known bracket metadata keys that expand to string values on the fact.
 * Each key maps to one or more fact columns that receive the resolved string.
 *
 * `lhName` overrides `lh_object_name` from a `$param` string — needed when a
 * fact step must pair a $ref's UID with a DIFFERENT name than the entity's
 * stored one. The canonical use is phrase-naming a kind (#872): a synonym
 * (1981) / inverse-phrase (1986) fact is self-referential
 * (`lh_object_uid = rh_object_uid = kind`) with the NEW phrase carried in
 * `lh_object_name` and the forward/canonical phrase in `rh_object_name`.
 * So `$self > 1986 > $self [lhName=$phrase]` writes the phrase into lh while
 * $self's resolved name supplies the forward phrase in rh.
 */
export const STRING_METADATA_KEYS: Record<string, string[]> = {
  definition: ["partial_definition", "full_definition"],
  partialDefinition: ["partial_definition"],
  fullDefinition: ["full_definition"],
  lhName: ["lh_object_name"],
};

/**
 * `[definedAs=$text]` writes a defining fact's definition the way the library
 * stores it (#1110, #1267): `partial_definition` = the text (the "that …"
 * clause, or a value's text), `full_definition` = "is a(n) <RH name> " + the
 * text, the RH being the supertype (1146) or the qualified kind (1726). This
 * is the rule of Clarity2's `domains/kind-definition.ts` `definitionOf`, which
 * the Modelling forms use; change the two together. `[definition=]` keeps the
 * same text in both columns, as an individual's classification has it.
 */
export const SPLIT_DEFINITION_KEY = "definedAs";

/** Whether the interpreter knows a bracket metadata key. */
export function isKnownBracketKey(key: string): boolean {
  return (
    key in PAIR_METADATA_KEYS ||
    key in STRING_METADATA_KEYS ||
    key === SPLIT_DEFINITION_KEY
  );
}
