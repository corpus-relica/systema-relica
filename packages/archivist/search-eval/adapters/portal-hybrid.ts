/**
 * `portal-hybrid`: search:hybrid (#959) through Portal's
 * `GET /generalSearch/hybrid` as benson. It answers one hit per thing, best
 * first, so the hits are scored in the order given. Stage: trigram.
 */
import { Hit } from '../metrics';
import { AdapterError, Fetch, SearchAdapter, SearchRequest } from './adapter';

interface HybridHit {
  uid: number;
  name: string;
  matchedName: string;
  matchedVia: number;
}

export function hybridHits(hits: HybridHit[]): Hit[] {
  return hits.map((hit, index) => ({
    uid: Number(hit.uid),
    name: hit.name,
    matchedName: hit.matchedName,
    matchedVia: Number(hit.matchedVia),
    rank: index + 1,
  }));
}

export function portalHybridAdapter(
  fetchFn: Fetch,
  token: string,
  portalUrl = process.env.PORTAL_URL || 'http://localhost:2204',
): SearchAdapter {
  return {
    name: 'portal-hybrid',
    stage: 'trigram',
    async search({ query, filter, valuesOf, limit }: SearchRequest) {
      const params = new URLSearchParams({
        query,
        limit: String(limit),
        ...(filter ? { filter: JSON.stringify(filter) } : {}),
        ...(valuesOf !== undefined ? { valuesOf: String(valuesOf) } : {}),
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
      };
      // Portal answers a caught error with HTTP 200 and success:false.
      if (body?.success === false)
        throw new AdapterError(`Portal: ${String(body.error)}`);
      if (!Array.isArray(body?.hits))
        throw new AdapterError('Portal answered without a hits list');
      return hybridHits(body.hits);
    },
  };
}
