import { BadRequestException } from "@nestjs/common";
import { SearchFilter, SearchFilterSchema } from "@relica/websocket-contracts";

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
