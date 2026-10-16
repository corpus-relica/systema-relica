import { roleOneOnLeft } from "../../fact/duplicates";
import type { MethodContext } from "../method-runtime.types";

/**
 * 1393 "is a next version of" (Gellish Part 4 §7.1.3): each version is its
 * own piece of information, and role 1 is the next version. Exactly 1393,
 * as Clarity2's value model reads it.
 */
export const NEXT_VERSION_OF = 1393;

/** At most this many versions in one tree, as Clarity2's value model reads. */
export const MAX_VERSIONS = 100;

export interface VersionTree {
  /** Every version in the tree, oldest first: by steps from a first version, then UID; a loop's versions last. */
  versions: number[];
  /** The branch ends: the versions nothing is a next version of (0, 1 or several). */
  current: number[];
}

/**
 * The version tree `uid` belongs to (#1186): every version reached along
 * 1393 either way, in the caller's collections (and global facts), at most
 * MAX_VERSIONS, each read by role from its phrase (#1248). Versions branch:
 * a newer version of v1 beside v2 makes two ends, and both are current. A
 * thing in no 1393 fact is a tree of one, its own current version.
 */
export async function versionTreeOf(
  ctx: MethodContext,
  uid: number,
): Promise<VersionTree> {
  const visible = ctx.visibleCollections;
  if (visible.length === 0) return { versions: [], current: [] };

  const seen = new Set<number>([uid]);
  const later = new Map<number, Set<number>>();
  const earlier = new Map<number, Set<number>>();
  const link = (map: Map<number, Set<number>>, from: number, to: number) =>
    map.set(from, (map.get(from) ?? new Set()).add(to));

  let frontier = [uid];
  while (frontier.length > 0) {
    const rows: any[] =
      (await ctx.graphService.execQuery(
        `SELECT fact_uid, lh_object_uid, rel_type_uid, rel_type_name, rh_object_uid
           FROM facts
          WHERE rel_type_uid = $1
            AND (lh_object_uid = ANY($2::bigint[]) OR rh_object_uid = ANY($2::bigint[]))
            AND (collection_uid = ANY($3::bigint[]) OR collection_uid IS NULL)
          ORDER BY fact_uid`,
        [NEXT_VERSION_OF, frontier, visible],
      )) ?? [];
    const readings = await ctx.factService.readingsOf(rows, visible);
    const next: number[] = [];
    for (const row of rows) {
      const [lh, rh] = [Number(row.lh_object_uid), Number(row.rh_object_uid)];
      const [newer, older] = roleOneOnLeft(row, readings) ? [lh, rh] : [rh, lh];
      if (newer === older) continue;
      link(later, older, newer);
      link(earlier, newer, older);
      for (const version of [newer, older]) {
        if (!seen.has(version) && seen.size < MAX_VERSIONS) {
          seen.add(version);
          next.push(version);
        }
      }
    }
    frontier = next;
  }

  const inTree = (set?: Set<number>) =>
    [...(set ?? [])].filter((v) => seen.has(v));
  const steps = new Map<number, number>();
  let level = [...seen]
    .filter((v) => inTree(earlier.get(v)).length === 0)
    .sort((a, b) => a - b);
  for (let step = 0; level.length > 0; step++) {
    level.forEach((v) => steps.set(v, step));
    level = [...new Set(level.flatMap((v) => inTree(later.get(v))))].filter(
      (v) => !steps.has(v),
    );
  }
  const versions = [...seen].sort(
    (a, b) => (steps.get(a) ?? Infinity) - (steps.get(b) ?? Infinity) || a - b,
  );
  // An end has no next version at all, even one past the cap.
  const current = versions.filter((v) => (later.get(v)?.size ?? 0) === 0);
  return { versions, current };
}
