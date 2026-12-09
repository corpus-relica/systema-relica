/**
 * A search endpoint the eval set can score (#960). An adapter answers one
 * query with entities, best first, one hit per entity.
 */
import { SearchFilter } from "@relica/websocket-contracts";
import { Hit } from "../metrics";
import { Stage } from "../types";
import { Uid } from "@relica/types";

export interface SearchRequest {
  query: string;
  filter?: SearchFilter;
  /** Search only this kind's values (resolved UID). */
  valuesOf?: number;
  /** How many fact rows (or hits) to ask for; a rank beyond it is a miss. */
  limit: Uid;
}

export interface SearchAdapter {
  name: string;
  /** What it can do: decides which known misses still apply. */
  stage: Stage;
  search(request: SearchRequest): Promise<Hit[]>;
}

/** The endpoint failed: never to be scored as an empty answer. */
export class AdapterError extends Error {}

export type Fetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;
