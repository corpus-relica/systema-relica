import {
  ago,
  bars,
  CHECK_MAX_AGE,
  checkCard,
  checkCards,
  collectionTotals,
  STATS_REQUEST,
} from "../format";

const now = new Date("2026-10-24T16:30:00.000Z");
const at = "2026-10-24T16:29:48.000Z";
const zero = { created: 0, updated: 0, deleted: 0 };

describe("dashboard formatting (#1043)", () => {
  it("asks every check with its maxAge, and every sweep", () => {
    expect(STATS_REQUEST.checks).toHaveLength(
      Object.keys(CHECK_MAX_AGE).length,
    );
    expect(STATS_REQUEST.checks).toContainEqual({
      name: "rootless-kinds",
      maxAge: 300,
    });
    expect(STATS_REQUEST.sweeps).toEqual([
      "rootless-kinds",
      "undefined-things",
      "name-drift",
    ]);
  });

  it("says how long ago", () => {
    expect(ago(at, now)).toBe("12 s ago");
    expect(ago("2026-10-24T16:26:00.000Z", now)).toBe("4 min ago");
    expect(ago("2026-10-24T13:30:00.000Z", now)).toBe("3 h ago");
    expect(ago("2026-10-22T16:30:00.000Z", now)).toBe("2 d ago");
  });

  it("reads coverage as a percentage, and a rebuild as running", () => {
    const value = {
      taxonomyEntities: 33243,
      lineageKeys: 332,
      supertypes: 4475,
      subtypesKeys: 4475,
      rebuilding: false,
    };
    const card = checkCard(
      "taxonomy-coverage",
      {
        "taxonomy-coverage": { status: "fail", value, computedAt: at, ms: 4 },
      },
      now,
    );
    expect(card).toEqual({
      title: "Taxonomy cache",
      status: "fail",
      headline: "0.9%",
      detail: "332 of 33,243 lineages, 4,475 of 4,475 subtype sets",
      computedAt: at,
    });
    expect(
      checkCard(
        "taxonomy-coverage",
        {
          "taxonomy-coverage": {
            status: "warn",
            value: { ...value, rebuilding: true },
            computedAt: at,
            ms: 4,
          },
        },
        now,
      ).detail,
    ).toBe("A rebuild is running");
  });

  it("shows a check that couldn't run, or wasn't asked, as unknown", () => {
    expect(
      checkCard(
        "row-counts",
        {
          "row-counts": {
            status: "unavailable",
            error: "timeout",
            computedAt: at,
          },
        },
        now,
      ),
    ).toEqual(
      expect.objectContaining({
        status: "unavailable",
        detail: "Couldn't check: timeout",
      }),
    );
    const cards = checkCards({}, now);
    expect(cards).toHaveLength(8);
    expect(cards.every((card) => card.status === "unavailable")).toBe(true);
  });

  it("explains rootless kinds, sequences and the last rebuild in words", () => {
    expect(
      checkCard(
        "rootless-kinds",
        {
          "rootless-kinds": {
            status: "fail",
            value: {
              supertypesWithNoSupertype: 1,
              chainsMissingAnything: 2,
              classifiedUnderButNeverDefined: 0,
            },
            computedAt: at,
            ms: 230,
          },
        },
        now,
      ),
    ).toEqual(
      expect.objectContaining({
        headline: "3 cut off",
        detail:
          "1 undefined supertype, 2 broken chains, 0 undefined kinds in use",
      }),
    );
    expect(
      checkCard(
        "uid-sequences",
        {
          "uid-sequences": {
            status: "fail",
            value: {
              fact: { last: 10, max: 12 },
              entity: { last: 5, max: 5 },
            },
            computedAt: at,
            ms: 1,
          },
        },
        now,
      ).detail,
    ).toBe("The facts sequence would hand out UIDs already taken");
    expect(
      checkCard(
        "last-rebuild",
        {
          "last-rebuild": {
            status: "warn",
            value: null,
            computedAt: at,
            ms: 1,
          },
        },
        now,
      ).headline,
    ).toBe("Unknown");
  });

  it("names the kinds with no lineage and those ordered without C3 (#46)", () => {
    const value = {
      status: "complete" as const,
      startedAt: at,
      finishedAt: at,
      lineageKeys: 72781,
      subtypesKeys: 9000,
      c3Errors: 2,
      c3Fallbacks: 19,
      error: null,
    };
    expect(
      checkCard(
        "last-rebuild",
        { "last-rebuild": { status: "warn", value, computedAt: at, ms: 1 } },
        now,
      ).detail,
    ).toBe(
      "72,781 lineages · 2 with no lineage (a cycle) · 19 ordered without C3",
    );
    expect(
      checkCard(
        "last-rebuild",
        {
          "last-rebuild": {
            status: "ok",
            value: { ...value, c3Errors: 0, c3Fallbacks: 0 },
            computedAt: at,
            ms: 1,
          },
        },
        now,
      ).detail,
    ).toBe("72,781 lineages");
  });

  it("lets a running rebuild speak for the cache cards", () => {
    const rebuild = {
      status: "running" as const,
      phase: "computing" as const,
      processed: 10,
      total: 100,
      progress: 7,
      c3Errors: [],
      c3Fallbacks: [],
      startedAt: "2026-10-24T16:29:30.000Z",
    };
    const cards = checkCards({}, now, rebuild);
    const last = cards.find((card) => card.title === "Last cache rebuild")!;
    expect(last).toEqual(
      expect.objectContaining({
        status: "warn",
        headline: "Rebuilding",
        detail: "Computing lineages · 7% · started 30 s ago",
        progress: 7,
      }),
    );
    expect(cards.find((card) => card.title === "Taxonomy cache")?.status).toBe(
      "warn",
    );
    // Once it ends, the checks speak again.
    expect(
      checkCards({}, now, { ...rebuild, status: "complete" }).find(
        (card) => card.title === "Last cache rebuild",
      )?.progress,
    ).toBeUndefined();
  });

  it("draws bars scaled to the busiest hour, nothing for an empty one", () => {
    const drawn = bars([0, 5, 10], 30, 20);
    expect(drawn[0].h).toBe(0);
    expect(drawn[1]).toEqual({ x: 10, y: 10, w: 9, h: 10 });
    expect(drawn[2]).toEqual({ x: 20, y: 0, w: 9, h: 20 });
  });

  it("sums the day's writes per collection, busiest first, with the rest", () => {
    const hour = (collections: any[], other = zero) => ({
      hour: at,
      total: zero,
      collections,
      other,
      renamed: 1,
      resynced: 0,
    });
    const totals = collectionTotals([
      hour([{ uid: 1, name: "a", created: 1, updated: 0, deleted: 0 }]),
      hour(
        [
          { uid: 2, name: "b", created: 5, updated: 0, deleted: 0 },
          { uid: 1, name: "a", created: 1, updated: 0, deleted: 0 },
        ],
        { created: 3, updated: 0, deleted: 1 },
      ),
    ]);
    expect(totals.rows.map((row) => [row.uid, row.created])).toEqual([
      [2, 5],
      [1, 2],
    ]);
    expect(totals.other).toEqual({ created: 3, updated: 0, deleted: 1 });
    expect(totals.renamed).toBe(2);
  });
});
