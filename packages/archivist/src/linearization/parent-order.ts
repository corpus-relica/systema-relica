import {
  ASPECT_UID,
  INFORMATION_UID,
  OCCURRENCE_UID,
  PHYSICAL_OBJECT_UID,
  RELATION_UID,
  ROLE_UID,
  STATE_UID,
} from "../bootstrapping";

/**
 * Deterministic parent order for C3 linearization (#1059).
 *
 * C3 breaks ties by the order of each entity's direct parents, and method
 * dispatch, the required-role walk and quintessential-type detection all read
 * the resulting lineage closest-first. So the order must come from the
 * taxonomy itself, never from the order Postgres happens to return rows in.
 *
 * Each entity's parents are sorted by (operator decisions 2026-09-23/24):
 *   1. category: the parent's quintessential category, in the precedence
 *      `get_entity_category` uses. So the first root a lineage reaches is
 *      always the entity's own category, and dispatch agrees with it. This
 *      only matters when an entity's parents are in different categories;
 *   2. specificity, deepest first: the LONGEST route from the root;
 *   3. the lower UID of the defining 1146/1726 fact.
 * An acknowledged compromise: ordering that takes roles into account is
 * deferred.
 */

/**
 * Category precedence, most specific first. It MUST stay in step with the
 * if/else chain in `GellishBaseService._getCategoryImpl`: that chain names
 * an entity's category, and this ranking puts that category's root first on
 * its lineage. A parent that reaches none of these roots ranks last.
 */
export const CATEGORY_PRECEDENCE: readonly number[] = [
  PHYSICAL_OBJECT_UID,
  ROLE_UID,
  INFORMATION_UID,
  ASPECT_UID,
  OCCURRENCE_UID,
  STATE_UID,
  RELATION_UID,
];

export interface TaxonomyFactRow {
  fact_uid: number | string;
  lh_object_uid: number | string;
  rh_object_uid: number | string;
}

/**
 * Build the C3 input graph (entity → ordered direct parents) from the
 * hierarchy rows of one entity.
 *
 * The rows must hold every ancestor's full parent set (what
 * `specializationHierarchyInline` returns), because category and depth are
 * computed from them alone:
 * - category(u): the best-ranked root among u and its ancestors;
 * - depth(u): 0 for an entity with no parents in the rows, otherwise 1 + the
 *   deepest parent.
 * A (child, parent) pair defined more than once (by both 1146 and 1726, or by
 * duplicate facts) is kept once, with its lowest fact UID. A cycle doesn't
 * hang here; C3 reports it.
 */
export function orderParents(
  rows: TaxonomyFactRow[],
): Record<string, number[]> {
  // child → (parent → lowest defining fact UID)
  const parents = new Map<number, Map<number, number>>();
  for (const row of rows) {
    const child = Number(row.lh_object_uid);
    const parent = Number(row.rh_object_uid);
    const factUid = Number(row.fact_uid);
    let forChild = parents.get(child);
    if (!forChild) parents.set(child, (forChild = new Map()));
    const known = forChild.get(parent);
    if (known === undefined || factUid < known) forChild.set(parent, factUid);
  }

  /** Memoized fold over u's parents; a node already on the stack gives `onCycle`. */
  const upward = (
    own: (uid: number) => number,
    combine: (acc: number, parentValue: number) => number,
    onCycle: number,
  ) => {
    const memo = new Map<number, number>();
    const visiting = new Set<number>();
    const value = (uid: number): number => {
      const known = memo.get(uid);
      if (known !== undefined) return known;
      if (visiting.has(uid)) return onCycle;
      visiting.add(uid);
      let result = own(uid);
      for (const parent of parents.get(uid)?.keys() ?? []) {
        result = combine(result, value(parent));
      }
      visiting.delete(uid);
      memo.set(uid, result);
      return result;
    };
    return value;
  };

  const UNRANKED = CATEGORY_PRECEDENCE.length;
  const category = upward(
    (uid) => {
      const rank = CATEGORY_PRECEDENCE.indexOf(uid);
      return rank === -1 ? UNRANKED : rank;
    },
    (best, parentRank) => Math.min(best, parentRank),
    UNRANKED,
  );
  const depth = upward(
    () => 0,
    (deepest, parentDepth) => Math.max(deepest, parentDepth + 1),
    0,
  );

  const graph: Record<string, number[]> = {};
  for (const [child, forChild] of parents) {
    graph[child] = [...forChild.entries()]
      .sort(
        ([parentA, factA], [parentB, factB]) =>
          category(parentA) - category(parentB) ||
          depth(parentB) - depth(parentA) ||
          factA - factB,
      )
      .map(([parent]) => parent);
  }
  return graph;
}
