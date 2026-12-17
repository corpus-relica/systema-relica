import { ASSERT_VALIDATORS } from "../native-registry";
import type { MethodContext } from "../../method-runtime.types";
import { Uid } from "@relica/types";

/**
 * #1349: `closePeriod` refuses a period that already ends
 * (`assert: periodMayEnd($periodRef)`). The queries are answered from the
 * small tables below.
 */

const OPEN_PERIOD = "60";
const ENDED_PERIOD = "61";
const ENDED_ALONE = "62"; // ends, and is the period of nothing
const ODD_END = "63"; // its end point has no time value
const STATE = "70";
const END_MS = "1760522400000"; // 2025-10-15T10:00:00.000Z

const ENDS: Record<Uid, { point: Uid; ms: string | null }> = {
  [ENDED_PERIOD]: { point: "80", ms: END_MS },
  [ENDED_ALONE]: { point: "81", ms: END_MS },
  [ODD_END]: { point: "82", ms: null },
};

const OWNERS: Record<Uid, Uid> = {
  [OPEN_PERIOD]: STATE,
  [ENDED_PERIOD]: STATE,
  [ODD_END]: STATE,
};

const NAMES: Record<Uid, string> = {
  [STATE]: "kitchen light - on",
  [ENDED_ALONE]: `period·${END_MS}`,
};

function makeCtx(visibleCollections: Uid[] = ["1000"]) {
  const execQuery = jest.fn(async (sql: string, params: unknown[]) => {
    const uid = params[0] as Uid;
    if (sql.includes("rel_type_uid = '1281'")) {
      return ENDS[uid] ? [ENDS[uid]] : [];
    }
    if (sql.includes("rel_type_uid = '4872'")) {
      return OWNERS[uid] ? [{ lh_object_uid: String(OWNERS[uid]) }] : [];
    }
    if (sql.includes("SELECT lh_object_name")) {
      return NAMES[uid] ? [{ lh_object_name: NAMES[uid] }] : [];
    }
    throw new Error(`unexpected query: ${sql}`);
  });
  const ctx = {
    graphService: { execQuery },
    visibleCollections,
  } as unknown as MethodContext;
  return { ctx, execQuery };
}

const mayEnd = ASSERT_VALIDATORS.periodMayEnd;

describe("periodMayEnd (#1349)", () => {
  it("passes a period with no end", async () => {
    const { ctx } = makeCtx();
    expect(await mayEnd(ctx, [OPEN_PERIOD])).toEqual({ valid: true });
  });

  it("refuses a period that ends, naming what it is the period of, its end and reanchorEnd", async () => {
    const { ctx } = makeCtx();
    expect(await mayEnd(ctx, [ENDED_PERIOD])).toEqual({
      valid: false,
      message: `"kitchen light - on" (${STATE}) already ends at 2025-10-15T10:00:00.000Z. reanchorEnd moves an end.`,
    });
  });

  it("names the period itself when it is the period of nothing", async () => {
    const { ctx } = makeCtx();
    expect(await mayEnd(ctx, [ENDED_ALONE])).toEqual({
      valid: false,
      message: `"period·${END_MS}" (${ENDED_ALONE}) already ends at 2025-10-15T10:00:00.000Z. reanchorEnd moves an end.`,
    });
  });

  it("names the end point when it carries no time", async () => {
    const { ctx } = makeCtx();
    const verdict = await mayEnd(ctx, [ODD_END]);
    expect(verdict.valid).toBe(false);
    expect(verdict.message).toBe(
      `"kitchen light - on" (${STATE}) already ends at point 82. reanchorEnd moves an end.`,
    );
  });

  it("reads only the caller's collections", async () => {
    const { ctx, execQuery } = makeCtx(["1000", "1001"]);
    await mayEnd(ctx, [ENDED_PERIOD]);
    for (const [, params] of execQuery.mock.calls) {
      expect(params).toContainEqual(["1000", "1001"]);
    }
  });

  it("passes for an empty scope without a query: the body's scoped reads see nothing either", async () => {
    const { ctx, execQuery } = makeCtx([]);
    expect(await mayEnd(ctx, [ENDED_PERIOD])).toEqual({ valid: true });
    expect(execQuery).not.toHaveBeenCalled();
  });

  it("wants one argument", async () => {
    const { ctx } = makeCtx();
    await expect(mayEnd(ctx, [])).rejects.toThrow(
      "assert: periodMayEnd expects 1 argument(s)",
    );
  });
});
