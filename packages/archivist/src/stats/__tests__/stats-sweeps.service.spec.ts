import { ADMIN_REQUIRED_MESSAGE } from "@relica/websocket-contracts";
import { StatsSweepsService, sweepKey } from "../stats-sweeps.service";
import { StatsHandlers } from "../../websocket/handlers/stats.handlers";
import { nameDriftSweepQuery, sweepItemsContextQuery } from "../checks.sql";
import { Uid } from "@relica/types";

const MARCS = "1000000000";
const PRIVATE = "1900000001";

const scope = (visible: Uid[], isAdmin = false) => ({
  visibleCollections: visible,
  writableCollections: [],
  isAdmin,
});

describe("dashboard sweeps (#1043)", () => {
  let strings: Map<string, string>;
  let execQuery: jest.Mock;
  let sweeps: StatsSweepsService;

  beforeEach(() => {
    strings = new Map();
    const redis = {
      get: async (key: string) => strings.get(key) ?? null,
      set: async (key: string, value: string) => {
        strings.set(key, value);
        return "OK";
      },
    };
    execQuery = jest.fn(async (sql: string, params: unknown[], settings) => {
      expect(settings).toEqual({ statement_timeout: "30s" });
      if (sql === nameDriftSweepQuery) {
        return [
          { uid: "11", detail: "car / auto" },
          { uid: "12", detail: "boat / ship" },
          { uid: "13", detail: "kite / glider" },
        ];
      }
      if (sql === sweepItemsContextQuery) {
        expect(params).toEqual([["11", "12", "13"]]);
        return [
          { uid: "11", name: "car", collections: [MARCS] },
          { uid: "12", name: "boat", collections: [PRIVATE] },
          // a global fact names it too: its collection is null
          { uid: "13", name: "kite", collections: [null, PRIVATE] },
        ];
      }
      throw new Error("unknown query");
    });
    sweeps = new StatsSweepsService(redis as any, { execQuery } as any);
    sweeps.now = () => new Date("2026-10-24T16:30:00.000Z");
  });

  it("answers null for a sweep that never ran, and runs nothing to read it", async () => {
    expect(await sweeps.read(["name-drift"], scope([MARCS]))).toEqual({
      "name-drift": null,
    });
    expect(execQuery).not.toHaveBeenCalled();
  });

  it("runs, keeps everything, and lists only what a fact the caller can see names", async () => {
    const result = await sweeps.run("name-drift", scope([MARCS], true));
    expect(result).toEqual(
      expect.objectContaining({
        name: "name-drift",
        status: "warn",
        ranAt: "2026-10-24T16:30:00.000Z",
        total: 3,
        // 13 is named by a global fact, so everyone sees it.
        items: [
          { uid: "11", name: "car", detail: "car / auto" },
          { uid: "13", name: "kite", detail: "kite / glider" },
        ],
        hidden: 1,
      }),
    );
    expect(JSON.parse(strings.get(sweepKey("name-drift"))!).items).toHaveLength(
      3,
    );

    const other = await sweeps.read(["name-drift"], scope([PRIVATE]));
    expect(other["name-drift"]?.items.map((item) => item.uid)).toEqual([
      "12",
      "13",
    ]);
    expect(other["name-drift"]?.hidden).toBe(1);
    expect(JSON.stringify(other)).not.toContain("car");
  });

  it("shares one run between admins asking at once", async () => {
    await Promise.all([
      sweeps.run("name-drift", scope([MARCS], true)),
      sweeps.run("name-drift", scope([MARCS], true)),
    ]);
    expect(execQuery).toHaveBeenCalledTimes(2); // the sweep and its context
  });

  it("lets only admins run a sweep, and refuses a malformed request", async () => {
    const handlers = new StatsHandlers({} as any, {} as any, sweeps, {} as any);
    await expect(
      handlers.handleRunSweep({
        name: "name-drift",
        callerScope: scope([MARCS]),
      }),
    ).rejects.toThrow(ADMIN_REQUIRED_MESSAGE);
    await expect(
      handlers.handleRunSweep({ name: "name-drift" }),
    ).rejects.toThrow("stats:run-sweep needs { name, callerScope }");
    await expect(handlers.handleGet({ checks: [] })).rejects.toThrow(
      "stats:get needs",
    );
    expect(execQuery).not.toHaveBeenCalled();
  });

  it("answers counters, checks, sweeps and the live rebuild together", async () => {
    const counters = {
      read: jest.fn(async () => ({ hours: [], lastWrite: null })),
    };
    const checks = { get: jest.fn(async () => ({})) };
    const rebuildStatus = {
      status: "running",
      phase: "computing",
      processed: 10,
      total: 100,
      progress: 7,
      c3Errors: [],
      c3Fallbacks: [],
    };
    const handlers = new StatsHandlers(counters as any, checks as any, sweeps, {
      status: () => rebuildStatus,
    } as any);
    const callerScope = scope([MARCS]);
    expect(
      await handlers.handleGet({
        checks: [{ name: "row-counts", maxAge: 60 }],
        sweeps: ["name-drift"],
        callerScope,
      }),
    ).toEqual({
      counters: { hours: [], lastWrite: null },
      checks: {},
      sweeps: { "name-drift": null },
      rebuild: rebuildStatus,
    });
    expect(counters.read).toHaveBeenCalledWith(callerScope);
    expect(checks.get).toHaveBeenCalledWith([
      { name: "row-counts", maxAge: 60 },
    ]);
  });
});
