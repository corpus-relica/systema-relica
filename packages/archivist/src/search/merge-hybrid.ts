import type { HybridMatch } from "./search.service";
import { Uid } from "@relica/types";

/** A meaning match from `vectorSearchQuery`, most similar first. */
export interface VectorMatch {
  uid: Uid;
  /** The thing's own name. */
  name: string;
  /** Its defining relation: 1146, 1225 or 1726. */
  via: number;
  /** Cosine similarity, already at or above the cut. */
  similarity: number;
}

/**
 * How search:hybrid merges name and meaning matches (#965), chosen by the
 * bake-off on eval set 1's tune split (ctx `965-hybrid-read-path/decision.md`).
 * Plain RRF lowered exact names and buried meaning matches (#961).
 */
export const MERGE = {
  /** A name match this good (the exact name, or the term as a whole word) leads. */
  strong: 0.8,
  /** How many weak name matches the meaning side also found go next. */
  agreeing: 1,
  /** How many meaning-only matches go ahead of the weak name matches. */
  meaningFirst: 5,
};

/**
 * Names first: the strong name matches in name order; then up to
 * `agreeing` weak name matches the meaning side also found; then up to
 * `meaningFirst` meaning-only matches; then the other agreeing ones; then the
 * weak name-only matches; then the other meaning-only matches. A thing found
 * both ways appears once, with both scores in `sources`. `score` only orders
 * the answer: 1 for the first hit, falling evenly.
 */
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
