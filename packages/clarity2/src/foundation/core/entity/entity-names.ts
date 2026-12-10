import type { EntityName } from "@relica/types";
import { Uid, compareUids, isUid } from "@relica/types";

/**
 * The name relations a panel lists (#1227), in the order it lists them.
 * A name fact relates a thing to itself, the name in `lh_object_name`
 * (the 1980 family lore), except the library's symbols (below).
 */
export const NAME_RELATION_ORDER = [
  "1981", // synonym
  "1982", // abbreviation
  "1983", // code
  "5523", // symbol
  "1984", // noun form
  "1985", // active form
  "5668", // infinitive
  "6066", // base phrase (a relation's forward reading, #17)
  "1986", // inverse phrase
] as const satisfies readonly Uid[];

const SYMBOL = "5523";
/** The library's 1,785 symbol facts read "megaohm is symbolised by Mohm". */
const SYMBOLISED_BY = "is symbolised by";

/** English, and "international" (codes, units): no language shown. */
const UNMARKED_LANGUAGES = new Set<Uid>(["910036", "589211"]);

/**
 * A thing's names from its facts (#1227), in NAME_RELATION_ORDER, then by
 * fact UID; the same name stored twice (in two collections, or as a fact
 * with the thing on both sides, which `getAllRelatedFacts` returns twice)
 * is listed once.
 *
 * A symbol says what it is the symbol for (`of`). The library's symbol
 * facts read "megaohm is symbolised by Mohm": the symbol in
 * `rh_object_name` (as search reads it, #959), the term on the left, and
 * 1,297 of the units carrying one are themselves named by the symbol, so
 * the term is a name the panel would otherwise never show. Add Name writes
 * "S is a symbol for x": the symbol on the left, like every other name.
 */
export function namesOf(uid: Uid, facts: any[]): EntityName[] {
  const order = new Map<Uid, number>(
    NAME_RELATION_ORDER.map((rel, index) => [rel, index]),
  );
  const seen = new Set<string>();
  return facts
    .filter(
      (f) =>
        order.has(f.rel_type_uid) &&
        f.lh_object_uid === uid &&
        f.rh_object_uid === uid,
    )
    .sort(
      (a, b) =>
        order.get(a.rel_type_uid)! - order.get(b.rel_type_uid)! ||
        compareUids(a.fact_uid, b.fact_uid),
    )
    .map((f): EntityName => {
      const rel = f.rel_type_uid;
      const languageUid: unknown = f.language_uid;
      const librarySymbol = rel === SYMBOL && f.rel_type_name === SYMBOLISED_BY;
      const name: EntityName = {
        name: (librarySymbol ? f.rh_object_name : f.lh_object_name) ?? "",
        relation: { uid: rel, name: f.rel_type_name ?? "" },
        language:
          isUid(languageUid) && !UNMARKED_LANGUAGES.has(languageUid)
            ? { uid: languageUid, name: f.language ?? "" }
            : null,
        factUid: f.fact_uid,
      };
      if (rel === SYMBOL) {
        name.of = (librarySymbol ? f.lh_object_name : f.rh_object_name) ?? "";
      }
      return name;
    })
    .filter((name) => {
      const key = JSON.stringify([
        name.relation.uid,
        name.name,
        name.of ?? "",
        name.language?.uid ?? null,
      ]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}
