import type {
  HybridSearchRetrieval,
  ResolveNet,
} from "@relica/websocket-contracts";
import type { HybridHit } from "../search/search.service";

export interface Found {
  net: ResolveNet;
  rank: number;
  sources: { trgm?: number; vector?: number };
}

export interface Candidate {
  uid: number;
  hit: HybridHit;
  found: Found[];
}

/**
 * One mention's candidates, merged by UID: every net that found each, and the
 * hit it was found best by. Ranked name hits first (in their order), then
 * what only the other nets found, by how many nets found it: in the lab the
 * other nets added evidence, not recall (#1309, resolve lab L3).
 */
export class CandidatePool {
  private readonly byUid = new Map<number, Candidate & { best: number }>();
  readonly vectors = new Set<HybridSearchRetrieval["vectors"]>();

  add(
    net: ResolveNet,
    hits: HybridHit[],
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

  nets(uid: number): ResolveNet[] {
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
      if (byName.length) return [0, Math.min(...byName.map((f) => f.rank)), 0];
      return [
        1,
        -new Set(c.found.map((f) => f.net)).size,
        Math.min(...c.found.map((f) => f.rank)),
      ];
    };
    return [...this.byUid.values()]
      .sort((a, b) => {
        const ka = key(a);
        const kb = key(b);
        return ka[0] - kb[0] || ka[1] - kb[1] || ka[2] - kb[2] || a.uid - b.uid;
      })
      .slice(0, limit)
      .map(({ uid, hit, found }) => ({ uid, hit, found }));
  }
}
