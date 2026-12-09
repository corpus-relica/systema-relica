import type {
  RelationTree,
  RelationTreeLink,
} from "@relica/websocket-contracts";
import { Readings, roleOneOnLeft } from "./duplicates";
import { byFactUid } from "../graph/uid-order";
import { compareUids, Uid } from "@relica/types";

/** At most this many things in one tree. */
export const MAX_TREE_MEMBERS = 100;

// The answer's shape is the wire contract's (`fact:getRelationTree`), so the
// methods and Clarity2 read one shape; its fields are described there.
export type { RelationTree };

type Query = (sql: string, params: unknown[]) => Promise<any[]>;
type ReadingsOf = (facts: any[], visible: Uid[]) => Promise<Readings>;

/**
 * The tree `uid` belongs to along `relationUid` (#1358): every thing reached
 * through facts of exactly that relation, either way, in the caller's
 * collections and global facts, each fact read by role from its phrase
 * (#1248). It knows nothing of what the relation means: the callers do (the
 * version readers and Clarity2's value model call it with 1393).
 *
 * A thing in no such fact is a tree of one: itself, an end. An empty scope
 * sees nothing and runs no query.
 */
export async function relationTreeOf(
  query: Query,
  readingsOf: ReadingsOf,
  uid: Uid,
  relationUid: Uid,
  visibleCollections: Uid[],
): Promise<RelationTree> {
  if (visibleCollections.length === 0) {
    return { members: [], links: [], ends: [], truncated: false };
  }

  const seen = new Set<Uid>([uid]);
  const read = new Map<Uid, RelationTreeLink>();
  let truncated = false;

  let frontier = [uid];
  while (frontier.length > 0) {
    const rows: any[] =
      (await query(
        `SELECT fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name,
                rh_object_uid, rh_object_name
           FROM facts
          WHERE rel_type_uid = $1
            AND (lh_object_uid = ANY($2::text[]) OR rh_object_uid = ANY($2::text[]))
            AND (collection_uid = ANY($3::text[]) OR collection_uid IS NULL)
          ORDER BY ${byFactUid()}`,
        [relationUid, frontier, visibleCollections],
      )) ?? [];
    const readings = await readingsOf(rows, visibleCollections);
    const next: Uid[] = [];
    for (const row of rows) {
      const lh = {
        uid: row.lh_object_uid,
        name: row.lh_object_name ?? "",
      };
      const rh = {
        uid: row.rh_object_uid,
        name: row.rh_object_name ?? "",
      };
      if (lh.uid === rh.uid) continue;
      const [role1, role2] = roleOneOnLeft(row, readings) ? [lh, rh] : [rh, lh];
      read.set(row.fact_uid, {
        factUid: row.fact_uid,
        role1,
        role2,
      });
      for (const { uid: other } of [role1, role2]) {
        if (seen.has(other)) continue;
        if (seen.size < MAX_TREE_MEMBERS) {
          seen.add(other);
          next.push(other);
        } else {
          truncated = true;
        }
      }
    }
    frontier = next;
  }

  const all = [...read.values()];
  const links = all
    .filter((l) => seen.has(l.role1.uid) && seen.has(l.role2.uid))
    .sort((a, b) => compareUids(a.factUid, b.factUid));

  // Steps from the members that are role 1 of no link, role 2 → role 1.
  const steps = new Map<Uid, number>();
  let level = [...seen]
    .filter((m) => !links.some((l) => l.role1.uid === m))
    .sort(compareUids);
  for (let step = 0; level.length > 0; step++) {
    level.forEach((m) => steps.set(m, step));
    level = [
      ...new Set(
        level.flatMap((m) =>
          links.filter((l) => l.role2.uid === m).map((l) => l.role1.uid),
        ),
      ),
    ].filter((m) => !steps.has(m));
  }
  const members = [...seen].sort(
    (a, b) =>
      (steps.get(a) ?? Infinity) - (steps.get(b) ?? Infinity) ||
      compareUids(a, b),
  );
  // An end is role 2 of no fact at all, even one reaching past the cap.
  const ends = members.filter((m) => !all.some((l) => l.role2.uid === m));
  return { members, links, ends, truncated };
}
