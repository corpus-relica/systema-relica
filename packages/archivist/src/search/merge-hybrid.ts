import type { HybridMatch } from "./search.service";
import { Uid } from "@relica/types";

export interface VectorMatch {
  uid: Uid;
  name: string;
  via: Uid;
  similarity: number;
}

export const MERGE = {
  strong: 0.8,
  agreeing: 1,
  meaningFirst: 5,
};

export function mergeHybrid(
  names: HybridMatch[],
  meanings: VectorMatch[],
  limit: number,
  rules = MERGE,
): HybridMatch[] {
  const similarity = new Map(meanings.map((m) => [m.uid, m.similarity]));
  const named = new Set(names.map((n) => n.uid));
  const withVector = (match: HybridMatch): HybridMatch =>
    similarity.has(match.uid)
      ? {
          ...match,
          sources: { ...match.sources, vector: similarity.get(match.uid) },
        }
      : match;
  const meaningOnly: HybridMatch[] = meanings
    .filter((m) => !named.has(m.uid))
    .map((m) => ({
      uid: m.uid,
      name: m.name,
      matchedName: m.name,
      matchedVia: m.via,
      score: 0,
      sources: { vector: m.similarity },
    }));
  const isStrong = (n: HybridMatch) => (n.sources.trgm ?? 0) >= rules.strong;
  const strong = names.filter(isStrong).map(withVector);
  const weak = names.filter((n) => !isStrong(n));
  const agreeing = weak.filter((n) => similarity.has(n.uid)).map(withVector);
  const nameOnly = weak.filter((n) => !similarity.has(n.uid));

  const order: HybridMatch[] = [];
  const placed = new Set<Uid>();
  const add = (list: HybridMatch[], most = Infinity) => {
    let added = 0;
    for (const match of list) {
      if (added >= most) break;
      if (placed.has(match.uid)) continue;
      order.push(match);
      placed.add(match.uid);
      added++;
    }
  };
  add(strong);
  add(agreeing, rules.agreeing);
  add(meaningOnly, rules.meaningFirst);
  add(agreeing);
  add(nameOnly);
  add(meaningOnly);

  const hits = order.slice(0, limit);
  return hits.map((hit, index) => ({
    ...hit,
    score: 1 - index / hits.length,
  }));
}
