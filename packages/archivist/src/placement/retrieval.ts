import type { HybridSearchRetrieval } from "@relica/websocket-contracts";
import { Uid } from "@relica/types";

export const RETRIEVE_K = 24;

export const NAME_HITS = 40;

const RRF_K = 60;

export const nearestKindsQuery = `
  SELECT e.uid
  FROM entity_embeddings e
  WHERE e.model_id = $2
    AND e.uid = ANY($3::text[])
  ORDER BY e.embedding <=> $1::vector, e.uid
  LIMIT $4
`;

export const NEAREST_KINDS_SETTINGS = {
  "hnsw.ef_search": "200",
  "hnsw.iterative_scan": "relaxed_order",
  "hnsw.max_scan_tuples": "50000",
};

export type Found = {
  uids: Uid[];
  retrieval: HybridSearchRetrieval;
};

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

export const meaningText = (term: string, definition: string) =>
  `${term}: ${definition}`;
