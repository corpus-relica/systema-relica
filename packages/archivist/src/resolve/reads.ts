import type {
  EntityMetadata,
  HybridSearchInput,
  HybridSearchRetrieval,
} from "@relica/websocket-contracts";
import type { HybridHit } from "../search/search.service";

/** The columns resolve reads from a fact row. UIDs may arrive as text (bigint). */
export interface FactRow {
  fact_uid: number | string;
  lh_object_uid: number | string;
  lh_object_name: string;
  rel_type_uid: number | string;
  rel_type_name: string;
  rh_object_uid: number | string;
  rh_object_name: string;
  uom_name?: string | null;
  partial_definition?: string | null;
  collection_name?: string | null;
}

export type Metadata = Pick<EntityMetadata, "nature" | "category">;

/**
 * Everything resolve reads, already scoped to the caller's collections. One
 * instance serves one call, memoised: the batch's mentions share their reads.
 */
export interface ResolveReads {
  search(
    input: HybridSearchInput,
  ): Promise<{ hits: HybridHit[]; retrieval: HybridSearchRetrieval }>;
  /** The thing's facts, either end, without its 1146 subtree. */
  factsOf(uid: number): Promise<FactRow[]>;
  /** Nature and category of each visible thing; hidden ones are left out. */
  metadata(uids: number[]): Promise<Map<number, Metadata>>;
  /** The kind and its subtypes (taxonomy cache). */
  coneOf(uid: number): Promise<Set<number>>;
  /** A kind's supertypes, nearest first, a level per entry (names). */
  kindChain(uid: number, steps: number): Promise<string[][]>;
  /** A kind's direct subtypes' names. */
  subtypeNames(uid: number): Promise<string[]>;
  /** A relation's required roles (#841: nearest declaration up its chain). */
  requiredRoles(
    uid: number,
  ): Promise<{ role1: Role | null; role2: Role | null }>;
  /**
   * Whether a thing can play a role (#1246): one of its kinds (or, for a kind,
   * itself) or their supertypes is granted the role, nearest grant first.
   */
  canPlay(thingUid: number, roleUid: number): Promise<boolean>;
}

export interface Role {
  uid: number;
  name: string;
}

export const uidOf = (value: number | string) => Number(value);

/** Memoises every read by its arguments, for one call. */
export function memoised(reads: ResolveReads): ResolveReads {
  const cache = new Map<string, Promise<unknown>>();
  const memo =
    <A extends unknown[], R>(name: string, fn: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> => {
      const key = `${name}:${JSON.stringify(args)}`;
      if (!cache.has(key)) {
        const p = fn(...args);
        // A failed read is not kept: the next asker tries again.
        p.catch(() => cache.delete(key));
        cache.set(key, p);
      }
      return cache.get(key) as Promise<R>;
    };
  return {
    search: memo("search", (i) => reads.search(i)),
    factsOf: memo("factsOf", (u) => reads.factsOf(u)),
    metadata: async (uids) => {
      const out = new Map<number, Metadata>();
      const each = await Promise.all(
        [...new Set(uids)].map((u) =>
          memo("metadata", (x: number) => reads.metadata([x]))(u),
        ),
      );
      for (const m of each) for (const [k, v] of m) out.set(k, v);
      return out;
    },
    coneOf: memo("coneOf", (u) => reads.coneOf(u)),
    kindChain: memo("kindChain", (u, s) => reads.kindChain(u, s)),
    subtypeNames: memo("subtypeNames", (u) => reads.subtypeNames(u)),
    requiredRoles: memo("requiredRoles", (u) => reads.requiredRoles(u)),
    canPlay: memo("canPlay", (t, r) => reads.canPlay(t, r)),
  };
}
