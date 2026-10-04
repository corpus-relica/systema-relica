/**
 * `portal-rest`: today's `search:general`, through Portal's
 * `GET /generalSearch/text` as benson (#960). That is the path NOUS's
 * `search_text` tool takes.
 *
 * The answer is fact rows sorted by name (no ranking), several per entity, so
 * hits are the rows' entities in order of first appearance. On every row of
 * the searched relations (1146, 1225, 1980, each with its subtypes, since
 * #959) the entity is the left side; a name row relates it to itself and
 * carries its own name on the right, except a library symbol ("megaohm is
 * symbolised by Mohm"), whose symbol is on the right.
 */
import { Hit } from "../metrics";
import { AdapterError, Fetch, SearchAdapter, SearchRequest } from "./adapter";

interface Row {
  lh_object_uid: number | string;
  lh_object_name: string;
  rel_type_uid: number | string;
  rel_type_name?: string;
  rh_object_uid: number | string;
  rh_object_name: string;
}

export function rowsToHits(rows: Row[]): Hit[] {
  const hits: Hit[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    const uid = Number(row.lh_object_uid);
    if (seen.has(uid)) continue;
    seen.add(uid);
    const via = Number(row.rel_type_uid);
    const nameRow = via !== 1146 && via !== 1225 && via !== 1726;
    const symbolOnRight =
      via === 5523 && row.rel_type_name === "is symbolised by";
    const selfRow = nameRow && Number(row.rh_object_uid) === uid;
    hits.push({
      uid,
      name: selfRow && !symbolOnRight ? row.rh_object_name : row.lh_object_name,
      matchedName: symbolOnRight ? row.rh_object_name : row.lh_object_name,
      matchedVia: via,
      rank: hits.length + 1,
    });
  }
  return hits;
}

export function portalRestAdapter(
  fetchFn: Fetch,
  token: string,
  portalUrl = process.env.PORTAL_URL || "http://localhost:2204",
): SearchAdapter {
  return {
    name: "portal-rest",
    stage: "substring",
    async search({ query, filter, valuesOf, limit }: SearchRequest) {
      const sent =
        valuesOf !== undefined
          ? // No values filter yet: a kind's constraint cone lists its values.
            { type: "constraint" as const, uid: valuesOf }
          : filter;
      const params = new URLSearchParams({
        searchTerm: query,
        page: "1",
        pageSize: String(limit),
        ...(sent ? { filter: JSON.stringify(sent) } : {}),
      });
      const url = `${portalUrl}/generalSearch/text?${params}`;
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
        facts?: Row[];
      };
      // Portal answers a caught error with HTTP 200 and success:false.
      if (body?.success === false)
        throw new AdapterError(`Portal: ${String(body.error)}`);
      if (!Array.isArray(body?.facts))
        throw new AdapterError("Portal answered without a facts list");
      return rowsToHits(body.facts);
    },
  };
}
