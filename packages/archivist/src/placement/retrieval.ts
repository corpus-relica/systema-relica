import type { HybridSearchRetrieval } from "@relica/websocket-contracts";
import { Uid } from "@relica/types";

/**
 * A new concept's nearest kinds (#1427), as ctx `place-eval/placelab/search.py`
 * finds them (#1426): two lists merged by reciprocal rank.
 * - names: search:hybrid on the word, kinds only (constraint 730000), 40 hits;
 * - meaning: the kinds whose stored embedding is nearest the concept's
 *   "word: definition", with NO similarity cut. search:hybrid keeps meaning
 *   matches only at cosine ≥ 0.35, which a definition-length query clears for
 *   about 5 kinds; the walk needs about 24 to start from.
 * Both keep only kinds of the (pruned) spine, so nothing excluded comes back.
 */

/** How many nearest kinds the placer starts from (place-eval's RETRIEVE_K). */
export const RETRIEVE_K = 24;

/** search:hybrid hits asked for on the word (place-eval's `names`). */
export const NAME_HITS = 40;

/** Reciprocal-rank constant (place-eval's 60). */
const RRF_K = 60;

/**
 * The nearest kinds to a vector among `$3` (the spine's kinds), no cut.
 * Positional: $1 the vector, $2 its model id, $3 the kinds, $4 how many.
 */
export const nearestKindsQuery = `
  SELECT e.uid
  FROM entity_embeddings e
  WHERE e.model_id = $2
    AND e.uid = ANY($3::text[])
  ORDER BY e.embedding <=> $1::vector, e.uid
  LIMIT $4
`;

/** The settings for that scan, as search:hybrid's (#965), for this statement only. */
export const NEAREST_KINDS_SETTINGS = {
  "hnsw.ef_search": "200",
  "hnsw.iterative_scan": "relaxed_order",
  "hnsw.max_scan_tuples": "50000",
};

/** What one concept's search answered. */
export type Found = {
  uids: Uid[];
  retrieval: HybridSearchRetrieval;
};

/** place-eval's merge: names first in ties, each list cut to `k` before merging. */
export function mergeRanks(
  byName: Uid[],
  byMeaning: Uid[],
  k = RETRIEVE_K,
): Uid[] {
  const score = new Map<Uid, number>();
  for (const list of [byName.slice(0, k), byMeaning.slice(0, k)])
    list.forEach((u, i) => score.set(u, (score.get(u) ?? 0) + 1 / (RRF_K + i)));
  return [...score.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, k)
    .map(([u]) => u);
}

/** The text a concept is embedded as (place-eval's). */
export const meaningText = (term: string, definition: string) =>
  `${term}: ${definition}`;
