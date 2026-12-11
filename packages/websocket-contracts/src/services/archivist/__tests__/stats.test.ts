import { ADMIN_REQUIRED_MESSAGE } from "../delete-scope";
import {
  MAX_CHECK_AGE_SECONDS,
  STATS_CHECKS,
  StatsActions,
  StatsGetPayloadSchema,
  StatsLastRebuildSchema,
  StatsRunSweepPayloadSchema,
  StatsSnapshotSchema,
} from "../stats";

const callerScope = {
  visibleCollections: ["1000000000"],
  writableCollections: ["1000000000"],
  defaultCollectionId: "1000000000",
  isAdmin: false,
};

const counts = { created: 0, updated: 0, deleted: 0 };

describe("dashboard stats contract (#1043)", () => {
  it("names the actions", () => {
    expect(StatsActions.GET).toBe("stats:get");
    expect(StatsActions.RUN_SWEEP).toBe("stats:run-sweep");
    expect(ADMIN_REQUIRED_MESSAGE).toBe("Admin access required");
  });

  it("takes the checks with their maxAge, the sweeps, and the caller description", () => {
    const payload = {
      checks: STATS_CHECKS.map((name) => ({ name, maxAge: 60 })),
      sweeps: ["rootless-kinds"],
      callerScope,
    };
    expect(StatsGetPayloadSchema.safeParse(payload).success).toBe(true);
    expect(
      StatsGetPayloadSchema.safeParse({ checks: [], callerScope }).success,
    ).toBe(true);
  });

  it("refuses an unknown check or sweep, a maxAge out of range, or no caller description", () => {
    const parse = (payload: unknown) =>
      StatsGetPayloadSchema.safeParse(payload).success;
    expect(
      parse({ checks: [{ name: "facts-sets", maxAge: 60 }], callerScope }),
    ).toBe(false);
    expect(
      parse({
        checks: [{ name: "row-counts", maxAge: MAX_CHECK_AGE_SECONDS + 1 }],
        callerScope,
      }),
    ).toBe(false);
    expect(
      parse({ checks: [{ name: "row-counts", maxAge: -1 }], callerScope }),
    ).toBe(false);
    expect(parse({ checks: [], sweeps: ["everything"], callerScope })).toBe(
      false,
    );
    expect(parse({ checks: [] })).toBe(false);
    expect(
      StatsRunSweepPayloadSchema.safeParse({ name: "name-drift" }).success,
    ).toBe(false);
  });

  it("reads an answer with computed, unavailable and missing checks, and only the asked sweeps", () => {
    const snapshot = StatsSnapshotSchema.parse({
      counters: {
        hours: [
          {
            hour: "2026-10-24T16:00:00.000Z",
            total: { created: 3, updated: 1, deleted: 0 },
            collections: [
              {
                uid: "1000000000",
                name: "Marc's Facts",
                ...counts,
                created: 2,
              },
              { uid: null, name: null, ...counts, created: 1 },
            ],
            other: counts,
            renamed: 0,
            resynced: 0,
          },
        ],
        lastWrite: {
          at: "2026-10-24T16:05:00.000Z",
          author: null,
          collection: null,
        },
      },
      checks: {
        "row-counts": {
          status: "ok",
          value: {
            facts: 56000,
            entities: 30000,
            kinds: 9000,
            individuals: 4000,
            values: 17000,
            collections: 60,
          },
          computedAt: "2026-10-24T16:05:00.000Z",
          ms: 12,
        },
        "rootless-kinds": {
          status: "unavailable",
          error: "timeout",
          computedAt: "2026-10-24T16:05:00.000Z",
        },
        "last-rebuild": {
          status: "ok",
          value: null,
          computedAt: "2026-10-24T16:05:00.000Z",
          ms: 1,
        },
      },
      sweeps: { "name-drift": null },
      rebuild: {
        status: "running",
        phase: "computing",
        processed: 100,
        total: 1000,
        progress: 7,
        c3Errors: [],
        c3Fallbacks: [],
      },
    });
    expect(snapshot.rebuild.status).toBe("running");
    expect(snapshot.checks["taxonomy-coverage"]).toBeUndefined();
    expect(snapshot.sweeps["rootless-kinds"]).toBeUndefined();
    expect(snapshot.sweeps["name-drift"]).toBeNull();
  });

  it("reads a last-rebuild record stored before #46 as no fallbacks", () => {
    const stored = {
      status: "complete",
      startedAt: "2026-12-01T10:00:00.000Z",
      finishedAt: "2026-12-01T10:05:00.000Z",
      lineageKeys: 72762,
      subtypesKeys: 9000,
      c3Errors: 19,
      error: null,
    };
    expect(StatsLastRebuildSchema.parse(stored).c3Fallbacks).toBe(0);
    expect(
      StatsLastRebuildSchema.parse({ ...stored, c3Errors: 0, c3Fallbacks: 19 })
        .c3Fallbacks,
    ).toBe(19);
  });
});
