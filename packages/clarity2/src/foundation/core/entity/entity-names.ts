import type { EntityName } from "@relica/types";
import { Uid, compareUids, isUid } from "@relica/types";

export const NAME_RELATION_ORDER = [
  "1981",
  "1982",
  "1983",
  "5523",
  "1984",
  "1985",
  "5668",
  "6066",
  "1986",
] as const satisfies readonly Uid[];

const SYMBOL = "5523";
const SYMBOLISED_BY = "is symbolised by";

const UNMARKED_LANGUAGES = new Set<Uid>(["910036", "589211"]);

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
