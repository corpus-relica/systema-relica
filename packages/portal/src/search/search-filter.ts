import { BadRequestException } from "@nestjs/common";
import {
  HybridSearchInput,
  HybridSearchInputSchema,
  SearchFilter,
  SearchFilterSchema,
} from "@relica/websocket-contracts";

/**
 * The `filter` query parameter of GET /generalSearch/text as a typed search
 * filter (#1104), or undefined when absent. It arrives as a nested query
 * object (`filter[type]=…&filter[uid]=…&filter[exclude][]=…&
 * filter[withoutValues]=true`, with strings) or as a JSON string. Anything
 * else is a 400.
 */
export function parseSearchFilterParam(raw: unknown): SearchFilter | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;

  let candidate: unknown = raw;
  if (typeof raw === "string") {
    try {
      candidate = JSON.parse(raw);
    } catch {
      candidate = undefined;
    }
  }
  if (candidate && typeof candidate === "object") {
    const { type, uid, exclude, withoutValues } = candidate as {
      type?: unknown;
      uid?: unknown;
      exclude?: unknown;
      withoutValues?: unknown;
    };
    const asNumber = (value: unknown) =>
      typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    const asBoolean = (value: unknown) =>
      value === "true" ? true : value === "false" ? false : value;
    candidate = {
      type,
      uid: asNumber(uid),
      // Kinds to leave out (#1122); a query string may send a single one.
      ...(exclude === undefined
        ? {}
        : {
            exclude: Array.isArray(exclude)
              ? exclude.map(asNumber)
              : typeof exclude === "string"
                ? [asNumber(exclude)]
                : exclude,
          }),
      // Leave out values (#1123).
      ...(withoutValues === undefined
        ? {}
        : { withoutValues: asBoolean(withoutValues) }),
    };
  }

  const parsed = SearchFilterSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new BadRequestException(
      'filter must be { type: "constraint" | "individuals-of", uid: positive integer, exclude?: positive integers, withoutValues?: boolean }',
    );
  }
  return parsed.data;
}

/**
 * GET /generalSearch/hybrid's query parameters as search:hybrid input (#959):
 * `query`, `filter` (as for /generalSearch/text), `valuesOf` (a kind UID) and
 * `limit` (1–100), numbers arriving as strings. Anything malformed is a 400.
 */
export function parseHybridSearchParams(params: {
  query?: unknown;
  filter?: unknown;
  valuesOf?: unknown;
  limit?: unknown;
}): HybridSearchInput {
  const asNumber = (value: unknown) =>
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  const filter = parseSearchFilterParam(params.filter);
  const parsed = HybridSearchInputSchema.safeParse({
    query: params.query,
    ...(filter ? { filter } : {}),
    ...(params.valuesOf === undefined || params.valuesOf === ""
      ? {}
      : { valuesOf: asNumber(params.valuesOf) }),
    ...(params.limit === undefined || params.limit === ""
      ? {}
      : { limit: asNumber(params.limit) }),
  });
  if (!parsed.success) {
    throw new BadRequestException(
      `Invalid hybrid search: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "query"} ${issue.message}`)
        .join("; ")}`,
    );
  }
  return parsed.data;
}
