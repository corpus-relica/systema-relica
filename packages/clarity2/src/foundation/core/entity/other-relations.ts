import type { FactSentence, OtherRelation } from "@relica/types";
import { NAME_RELATION_ORDER } from "./entity-names";
import { type Rels, lhRef, rhRef, rowsOf } from "./fact-refs";

const NAME_RELS = new Set<number>(NAME_RELATION_ORDER);

/**
 * What a panel section reads: these relations, with the entity on this side
 * ("both" for either). The "Other relations" list shows the rest (#1228).
 */
export interface Covered {
  rels: Rels;
  selfOn: "lh" | "rh" | "both";
}

/**
 * What the common part of every panel reads (#1226, #1227): taxonomy,
 * classification and values (1146, 1225, 1726) on either side. A thing's
 * names (a name relation with the thing on both sides) are left out too.
 */
const COMMON_COVERED: Covered[] = [
  { rels: [1146, 1225, 1726], selfOn: "both" },
];

/** How many facts of one relation the list shows; the rest are counted. */
export const OTHER_FACTS_SHOWN = 10;

const isCovered = (uid: number, fact: any, covered: Covered[]) =>
  covered.some(({ rels, selfOn }) => {
    if (rowsOf([fact], rels).length === 0) return false;
    if (selfOn === "both") return true;
    return Number(fact[`${selfOn}_object_uid`]) === uid;
  });

/**
 * An entity's one-step facts no section shows (#1228), grouped by relation,
 * each as its stored sentence ("Jean-Claude is father of Marc-Philippe"):
 * that stays right for facts stored in the inverse reading and for 5138's
 * located-first convention, without guessing which side is which. Leaves
 * out what the common part reads, a section's `covered` relations, and
 * `coveredFactUids` (facts a section read through a cone). Groups with the
 * most facts first, then by relation UID; facts by UID; the first
 * OTHER_FACTS_SHOWN of each.
 */
export function otherRelations(
  uid: number,
  facts: any[],
  covered: Covered[] = [],
  coveredFactUids: ReadonlySet<number> = new Set(),
): OtherRelation[] {
  const all = [...COMMON_COVERED, ...covered];
  const seen = new Set<number>();
  const groups = new Map<number, any[]>();
  for (const fact of [...facts].sort(
    (a, b) => Number(a.fact_uid) - Number(b.fact_uid),
  )) {
    const factUid = Number(fact.fact_uid);
    if (seen.has(factUid) || coveredFactUids.has(factUid)) continue;
    seen.add(factUid);
    const lh = Number(fact.lh_object_uid);
    const rh = Number(fact.rh_object_uid);
    if (lh !== uid && rh !== uid) continue;
    // a name: the thing related to itself by a name relation
    if (lh === uid && rh === uid && NAME_RELS.has(Number(fact.rel_type_uid))) {
      continue;
    }
    if (isCovered(uid, fact, all)) continue;
    const rel = Number(fact.rel_type_uid);
    if (!groups.has(rel)) groups.set(rel, []);
    groups.get(rel)!.push(fact);
  }
  return [...groups.entries()]
    .sort(([relA, a], [relB, b]) => b.length - a.length || relA - relB)
    .map(([rel, group]) => ({
      relation: { uid: rel, name: group[0].rel_type_name ?? "" },
      total: group.length,
      facts: group.slice(0, OTHER_FACTS_SHOWN).map(
        (f): FactSentence => ({
          factUid: Number(f.fact_uid),
          lh: lhRef(f),
          phrase: f.rel_type_name ?? "",
          rh: rhRef(f),
        }),
      ),
    }));
}
