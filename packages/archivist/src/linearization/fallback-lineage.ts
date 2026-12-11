import { Uid } from "@relica/types";

/** A kind is among its own ancestors: no lineage order exists (#46). */
export class LineageCycleError extends Error {
  constructor(readonly uid: Uid) {
    super(`The ancestors of ${uid} form a cycle`);
    this.name = "LineageCycleError";
  }
}

/**
 * A lineage for a kind whose ordered parents C3 can't merge (#46).
 *
 * Gellish gives a kind a SET of supertypes; their order is Relica's
 * (`orderParents`: category, then the longest route from the root, then the
 * defining fact UID). C3 also requires every parent's own lineage to agree
 * on the order of the ancestors they share, and two parents can disagree
 * (4838 qualitative bounding of an aspect, 1772 positioning in a property
 * space, three equipment kinds on Gellish 2020). Then this order is used:
 *
 * - the kind first, and every ancestor after all of its subtypes among the
 *   kind's ancestors (a topological order, as C3's);
 * - among the ancestors that may come next, the one met first by a
 *   depth-first walk from the kind through its parents in Relica's order.
 *   So the nearest, category-first parent's chain comes first, and the first
 *   quintessential root on the lineage is the kind's category.
 *
 * It gives up C3's monotonicity (a kind's lineage keeping each parent's own
 * order), which matters only when one method name is mounted on two of the
 * kind's ancestors. The result depends only on `graph`, never on row order.
 *
 * `graph` is `orderParents`'s output: each kind's direct parents, in order.
 * Throws `LineageCycleError` when the ancestors form a cycle.
 */
export function fallbackLineage(
  uid: Uid,
  graph: Record<string, readonly Uid[]>,
): Uid[] {
  const parentsOf = (u: Uid): readonly Uid[] => graph[u] ?? [];

  // First appearance in a depth-first, parents-in-order walk from the kind.
  const rank = new Map<Uid, number>();
  const stack: Uid[] = [uid];
  while (stack.length > 0) {
    const u = stack.pop()!;
    if (rank.has(u)) continue;
    rank.set(u, rank.size);
    const parents = parentsOf(u);
    for (let i = parents.length - 1; i >= 0; i--) {
      if (!rank.has(parents[i])) stack.push(parents[i]);
    }
  }

  // How many of each ancestor's subtypes (among the ancestors) are not placed yet.
  const waitingOn = new Map<Uid, number>();
  for (const u of rank.keys()) waitingOn.set(u, 0);
  for (const u of rank.keys()) {
    for (const p of new Set(parentsOf(u))) {
      waitingOn.set(p, waitingOn.get(p)! + 1);
    }
  }

  const ready: Uid[] = [...rank.keys()].filter((u) => waitingOn.get(u) === 0);
  const lineage: Uid[] = [];
  while (ready.length > 0) {
    let next = 0;
    for (let i = 1; i < ready.length; i++) {
      if (rank.get(ready[i])! < rank.get(ready[next])!) next = i;
    }
    const u = ready.splice(next, 1)[0];
    lineage.push(u);
    for (const p of new Set(parentsOf(u))) {
      const left = waitingOn.get(p)! - 1;
      waitingOn.set(p, left);
      if (left === 0) ready.push(p);
    }
  }

  if (lineage.length !== rank.size || lineage[0] !== uid) {
    throw new LineageCycleError(uid);
  }
  return lineage;
}
