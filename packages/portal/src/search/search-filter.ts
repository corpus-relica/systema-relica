import { BadRequestException } from "@nestjs/common";
import { SearchFilter, SearchFilterSchema } from "@relica/websocket-contracts";

/**
 * The `filter` query parameter of GET /generalSearch/text as a typed search
 * filter (#1104), or undefined when absent. It arrives as a nested query
 * object (`filter[type]=…&filter[uid]=…`, with a string uid) or as a JSON
 * string. Anything else is a 400.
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
    const { type, uid } = candidate as { type?: unknown; uid?: unknown };
    candidate = {
      type,
      uid: typeof uid === "string" && uid.trim() !== "" ? Number(uid) : uid,
    };
  }

  const parsed = SearchFilterSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new BadRequestException(
      'filter must be { type: "constraint" | "individuals-of", uid: positive integer }',
    );
  }
  return parsed.data;
}
