import { checkKey, StatsChecksService } from "../stats-checks.service";
import {
  danglingCollectionsQuery,
  embeddedCountQuery,
  rootlessKindsCountsQuery,
  rowCountsQuery,
  taxonomyEntitiesQuery,
  uidSequencesQuery,
  unrootedRelationsQuery,
} from "../checks.sql";
import { countEmbeddableThingsQuery } from "../../graph/queries.pg";

/** get/set and a SCAN that answers keys from a list. */
class FakeRedis {
  strings = new Map<string, string>();
  keys: string[] = [];
  async get(key: string) {
    return this.strings.get(key) ?? null;
  }
  async set(key: string, value: string) {
    this.strings.set(key, value);
    return "OK";
  }
  async scan(_cursor: string, _match: string, pattern: string) {
    const re = new RegExp(`^${pattern.replace(/\*/g, "[^:]*")}$`);
    return ["0", this.keys.filter((key) => re.test(key))];
  }
}

const keys = (n: number, kind: string) =>
  Array.from({ length: n }, (_, i) => `rlc:entity:${i + 1}:${kind}`);

describe("dashboard checks (#1043)", () => {
  let redis: FakeRedis;
  let rows: Map<string, Record<string, unknown>>;
  let execQuery: jest.Mock;
  let rebuild: { status: jest.Mock; lastRebuild: jest.Mock };
  let checks: StatsChecksService;
  let clock: Date;

  beforeEach(() => {
    redis = new FakeRedis();
    redis.keys = [...keys(100, "lineage"), ...keys(10, "subtypes")];
    rows = new Map<string, Record<string, unknown>>([
      [taxonomyEntitiesQuery, { lh: 100, rh: 10 }],
      [
        rowCountsQuery,
        {
          facts: 500,
          entities: 300,
          kinds: 100,
          individuals: 50,
          values: 40,
          collections: 3,
        },
      ],
      [
        uidSequencesQuery,
        {
          fact_last: "2000000500",
          fact_max: "2000000500",
          entity_last: "1000000300",
          entity_max: "1000000299",
        },
      ],
      [
        rootlessKindsCountsQuery,
        { no_supertype: 0, chain_misses: 0, never_defined: 0 },
      ],
      [danglingCollectionsQuery, { collections: 0, facts: 0 }],
      [unrootedRelationsQuery, { relations: 1, facts: 1 }],
      [countEmbeddableThingsQuery, { total: 200 }],
      [embeddedCountQuery, { embedded: 190 }],
    ]);
    execQuery = jest.fn(async (sql: string) => {
      if (!rows.has(sql)) throw new Error("unknown query");
      return [rows.get(sql)];
    });
    const cache = { allDescendantsOf: jest.fn(async () => []) };
    rebuild = {
      status: jest.fn(() => ({ status: "idle" })),
      lastRebuild: jest.fn(async () => null),
    };
    checks = new StatsChecksService(
      redis as any,
      { execQuery } as any,
      cache as any,
      rebuild as any,
    );
    clock = new Date("2026-10-24T16:30:00.000Z");
    checks.now = () => clock;
  });

  const ask = (name: any, maxAge = 60) => checks.get([{ name, maxAge }]);

  it("computes each check, keeps it, and answers from it while it is young enough", async () => {
    const first = await ask("row-counts");
    expect(first["row-counts"]).toEqual(
      expect.objectContaining({
        status: "ok",
        value: expect.objectContaining({ facts: 500 }),
        computedAt: "2026-10-24T16:30:00.000Z",
      }),
    );
    expect(redis.strings.has(checkKey("row-counts"))).toBe(true);
    expect(execQuery).toHaveBeenCalledTimes(1);

    clock = new Date("2026-10-24T16:30:59.000Z");
    await ask("row-counts");
    expect(execQuery).toHaveBeenCalledTimes(1);

    clock = new Date("2026-10-24T16:31:01.000Z");
    const later = await ask("row-counts");
    expect(execQuery).toHaveBeenCalledTimes(2);
    expect(later["row-counts"]?.computedAt).toBe("2026-10-24T16:31:01.000Z");

    await ask("row-counts", 0);
    expect(execQuery).toHaveBeenCalledTimes(3);
  });

  it("runs the cache checks again once a rebuild starts or finishes, however young", async () => {
    await ask("taxonomy-coverage");
    await ask("row-counts");
    expect(execQuery).toHaveBeenCalledTimes(2);

    rebuild.status.mockReturnValue({ status: "running" });
    clock = new Date("2026-10-24T16:30:10.000Z");
    await ask("taxonomy-coverage");
    await ask("row-counts");
    expect(execQuery).toHaveBeenCalledTimes(3);

    rebuild.status.mockReturnValue({
      status: "complete",
      finishedAt: "2026-10-24T16:30:20.000Z",
    });
    clock = new Date("2026-10-24T16:30:25.000Z");
    await ask("taxonomy-coverage");
    expect(execQuery).toHaveBeenCalledTimes(4);
    // Stored after the rebuild finished: young enough again.
    await ask("taxonomy-coverage");
    expect(execQuery).toHaveBeenCalledTimes(4);
  });

  it("shares one run between viewers asking at the same time", async () => {
    await Promise.all([
      ask("row-counts"),
      ask("row-counts"),
      ask("row-counts"),
    ]);
    expect(execQuery).toHaveBeenCalledTimes(1);
  });

  it("answers unavailable with the reason when a check can't run", async () => {
    rows.delete(rowCountsQuery);
    expect((await ask("row-counts"))["row-counts"]).toEqual({
      status: "unavailable",
      error: "unknown query",
      computedAt: "2026-10-24T16:30:00.000Z",
    });
  });

  it("is green when every taxonomy entity has its key, red when keys go missing", async () => {
    expect((await ask("taxonomy-coverage", 0))["taxonomy-coverage"]).toEqual(
      expect.objectContaining({
        status: "ok",
        value: {
          taxonomyEntities: 100,
          lineageKeys: 100,
          supertypes: 10,
          subtypesKeys: 10,
          rebuilding: false,
        },
      }),
    );
    // The 1% incident: the keys are gone, the facts are not.
    redis.keys = keys(1, "lineage");
    expect(
      (await ask("taxonomy-coverage", 0))["taxonomy-coverage"]?.status,
    ).toBe("fail");
    // One short of 101 (a C3 failure, say) only warns.
    redis.keys = [...keys(100, "lineage"), ...keys(10, "subtypes")];
    rows.set(taxonomyEntitiesQuery, { lh: 101, rh: 10 });
    expect(
      (await ask("taxonomy-coverage", 0))["taxonomy-coverage"]?.status,
    ).toBe("warn");
    rows.set(taxonomyEntitiesQuery, { lh: 100, rh: 10 });
    redis.keys = [...keys(100, "lineage"), ...keys(9, "subtypes")];
    expect(
      (await ask("taxonomy-coverage", 0))["taxonomy-coverage"]?.status,
    ).toBe("fail");
    rebuild.status.mockReturnValue({ status: "running" });
    expect((await ask("taxonomy-coverage", 0))["taxonomy-coverage"]).toEqual(
      expect.objectContaining({
        status: "warn",
        value: expect.objectContaining({ rebuilding: true }),
      }),
    );
  });

  it("fails a sequence behind its table, a rootless kind or a dangling collection", async () => {
    expect((await ask("uid-sequences"))["uid-sequences"]).toEqual(
      expect.objectContaining({
        status: "ok",
        value: {
          fact: { last: 2000000500, max: 2000000500 },
          entity: { last: 1000000300, max: 1000000299 },
        },
      }),
    );
    rows.set(uidSequencesQuery, {
      fact_last: "2000000400",
      fact_max: "2000000500",
      entity_last: "1000000300",
      entity_max: "1000000299",
    });
    expect((await ask("uid-sequences", 0))["uid-sequences"]?.status).toBe(
      "fail",
    );

    expect((await ask("rootless-kinds"))["rootless-kinds"]?.status).toBe("ok");
    rows.set(rootlessKindsCountsQuery, {
      no_supertype: 0,
      chain_misses: 2,
      never_defined: 0,
    });
    expect((await ask("rootless-kinds", 0))["rootless-kinds"]).toEqual(
      expect.objectContaining({
        status: "fail",
        value: {
          supertypesWithNoSupertype: 0,
          chainsMissingAnything: 2,
          classifiedUnderButNeverDefined: 0,
        },
      }),
    );

    rows.set(danglingCollectionsQuery, { collections: 1, facts: 4 });
    expect(
      (await ask("dangling-collections"))["dangling-collections"]?.status,
    ).toBe("fail");
  });

  it("warns on an unrooted relation and on embeddings a little short", async () => {
    expect(
      (await ask("unrooted-relations"))["unrooted-relations"]?.status,
    ).toBe("warn");
    expect((await ask("embeddings-coverage"))["embeddings-coverage"]).toEqual(
      expect.objectContaining({
        status: "warn",
        value: { things: 200, embedded: 190 },
      }),
    );
    rows.set(embeddedCountQuery, { embedded: 100 });
    expect(
      (await ask("embeddings-coverage", 0))["embeddings-coverage"]?.status,
    ).toBe("fail");
  });

  it("reads the last rebuild: unknown warns, an error fails", async () => {
    expect((await ask("last-rebuild"))["last-rebuild"]).toEqual(
      expect.objectContaining({ status: "warn", value: null }),
    );
    rebuild.lastRebuild.mockResolvedValue({
      status: "error",
      startedAt: null,
      finishedAt: "2026-10-24T10:00:00.000Z",
      lineageKeys: null,
      subtypesKeys: null,
      c3Errors: 0,
      c3Fallbacks: 0,
      error: "database went away",
    });
    expect((await ask("last-rebuild", 0))["last-rebuild"]?.status).toBe("fail");
  });

  it("reads kinds ordered without C3 as information, a kind with no lineage as a warning (#46)", async () => {
    const complete = {
      status: "complete" as const,
      startedAt: "2026-12-11T10:00:00.000Z",
      finishedAt: "2026-12-11T10:05:00.000Z",
      lineageKeys: 72781,
      subtypesKeys: 9000,
      c3Errors: 0,
      c3Fallbacks: 19,
      error: null,
    };
    rebuild.lastRebuild.mockResolvedValue(complete);
    expect((await ask("last-rebuild", 0))["last-rebuild"]?.status).toBe("ok");
    rebuild.lastRebuild.mockResolvedValue({ ...complete, c3Errors: 2 });
    expect((await ask("last-rebuild", 0))["last-rebuild"]?.status).toBe("warn");
  });

  it("runs nothing on its own", async () => {
    jest.useFakeTimers();
    try {
      jest.advanceTimersByTime(24 * 3600 * 1000);
      expect(execQuery).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
