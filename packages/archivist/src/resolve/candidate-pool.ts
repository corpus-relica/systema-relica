import type {
  HybridSearchRetrieval,
  ResolveNet,
} from "@relica/websocket-contracts";
import type { HybridHit } from "../search/search.service";
import { compareUids, Uid } from "@relica/types";

export interface Found {
  net: ResolveNet;
  rank: number;
  sources: { trgm?: number; vector?: number };
}

/**
 * A hit as resolve holds it: one a net found by walking the graph, not by a
 * name, has no naming fact, so its `matchedVia` is null.
 */
export type PoolHit = Omit<HybridHit, "matchedVia"> & {
  matchedVia: Uid | null;
};

export interface Candidate {
  uid: Uid;
  hit: PoolHit;
  found: Found[];
}

/**
 * One mention's candidates, merged by UID: every net that found each, and the
 * hit it was found best by. Ranked name hits first, those more nets also found
 * ahead (then in their name order), then what only the other nets found, by
 * how many nets found it: in the lab the other nets added evidence, not recall
 * (#1309, resolve lab L3). The nets count among name hits too since #1310: a
 * name like "kitchen" can find more than 8 things, and the one a related
 * thing's neighbours also found (the Oracle's kitchen) mustn't be cut.
 */
export class CandidatePool {
  private readonly byUid = new Map<Uid, Candidate & { best: number }>();
  readonly vectors = new Set<HybridSearchRetrieval["vectors"]>();

  add(
    net: ResolveNet,
    hits: PoolHit[],
    vectors?: HybridSearchRetrieval["vectors"],
  ) {
    if (vectors) this.vectors.add(vectors);
    hits.forEach((hit, rank) => {
      const c = this.byUid.get(hit.uid) ?? {
        uid: hit.uid,
        hit,
        found: [],
        best: Infinity,
      };
      c.found.push({ net, rank, sources: hit.sources ?? {} });
      if (rank < c.best) {
        c.best = rank;
        if (net === "name" || !c.found.some((f) => f.net === "name"))
          c.hit = hit;
      }
      this.byUid.set(hit.uid, c);
    });
  }

  nets(uid: Uid): ResolveNet[] {
    return [...new Set(this.byUid.get(uid)?.found.map((f) => f.net) ?? [])];
  }

  /** The vectors state of the mention's searches: `unavailable` if any was. */
  retrieval(): HybridSearchRetrieval {
    if (this.vectors.has("unavailable")) return { vectors: "unavailable" };
    if (this.vectors.has("used")) return { vectors: "used" };
    return { vectors: "skipped" };
  }

  ranked(limit: number): Candidate[] {
    const key = (c: Candidate) => {
      const byName = c.found.filter((f) => f.net === "name");
      const nets = -new Set(c.found.map((f) => f.net)).size;
      if (byName.length)
        return [0, nets, Math.min(...byName.map((f) => f.rank))];
      return [1, nets, Math.min(...c.found.map((f) => f.rank))];
    };
    return [...this.byUid.values()]
      .sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        return (
          ka[0] - kb[0] ||
          ka[1] - kb[1] ||
          ka[2] - kb[2] ||
          compareUids(a.uid, b.uid)
        );
      })
      .slice(0, limit)
      .map(({ uid, hit, found }) => ({ uid, hit, found }));
  }
}
