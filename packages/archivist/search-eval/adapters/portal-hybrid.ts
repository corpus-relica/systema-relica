/**
 * search:hybrid through Portal's `GET /generalSearch/hybrid` as benson. It
 * answers one hit per thing, best first, so the hits are scored in the order
 * given.
 *
 * - `portal-hybrid` (#959): names only (`vectors=false`). Stage: trigram.
 * - `portal-hybrid-vectors` (#965): names and meaning matches. Stage:
 *   embeddings. An answer whose meaning search was `unavailable` (NOUS down,
 *   slow or unconfigured) fails the run: it must never be scored as an
 *   embeddings run.
 */
import { Hit } from "../metrics";
import { AdapterError, Fetch, SearchAdapter, SearchRequest } from "./adapter";
import { Uid } from "@relica/types";

interface HybridHit {
  uid: Uid;
  name: string;
  matchedName: string;
  matchedVia: number;
}

export function hybridHits(hits: HybridHit[]): Hit[] {
  return hits.map((hit, index) => ({
    uid: hit.uid,
    name: hit.name,
    matchedName: hit.matchedName,
    matchedVia: Number(hit.matchedVia),
    rank: index + 1,
  }));
}

export function portalHybridAdapter(
  fetchFn: Fetch,
  token: string,
  portalUrl = process.env.PORTAL_URL || "http://localhost:2204",
): SearchAdapter {
  return hybridAdapter(fetchFn, token, portalUrl, false);
}

export function portalHybridVectorsAdapter(
  fetchFn: Fetch,
  token: string,
  portalUrl = process.env.PORTAL_URL || "http://localhost:2204",
): SearchAdapter {
  return hybridAdapter(fetchFn, token, portalUrl, true);
}

function hybridAdapter(
  fetchFn: Fetch,
  token: string,
  portalUrl: string,
  vectors: boolean,
): SearchAdapter {
  return {
    name: vectors ? "portal-hybrid-vectors" : "portal-hybrid",
    stage: vectors ? "embeddings" : "trigram",
    async search({ query, filter, valuesOf, limit }: SearchRequest) {
      const params = new URLSearchParams({
        query,
        limit: String(limit),
        ...(filter ? { filter: JSON.stringify(filter) } : {}),
        ...(valuesOf !== undefined ? { valuesOf: String(valuesOf) } : {}),
        ...(vectors ? {} : { vectors: "false" }),
      });
      const url = `${portalUrl}/generalSearch/hybrid?${params}`;
      let response: Awaited<ReturnType<Fetch>>;
      try {
        response = await fetchFn(url, {
          headers: { authorization: `Bearer ${token}` },
        });
      } catch (error) {
        throw new AdapterError(
          `Portal unreachable: ${(error as Error).message}`,
        );
      }
      if (!response.ok)
        throw new AdapterError(`Portal answered HTTP ${response.status}`);
      const body = (await response.json()) as {
        success?: boolean;
        error?: unknown;
        hits?: HybridHit[];
        retrieval?: { vectors?: string };
      };
      // Portal answers a caught error with HTTP 200 and success:false.
      if (body?.success === false)
        throw new AdapterError(`Portal: ${String(body.error)}`);
      if (!Array.isArray(body?.hits))
        throw new AdapterError("Portal answered without a hits list");
      if (vectors && body.retrieval?.vectors === "unavailable")
        throw new AdapterError(
          "Meaning search was unavailable (is NOUS running, with a key?)",
        );
      if (vectors && !body.retrieval)
        throw new AdapterError(
          "Portal answered without `retrieval`: is it running #965?",
        );
      return hybridHits(body.hits);
    },
  };
}
