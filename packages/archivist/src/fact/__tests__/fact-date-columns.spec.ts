import { Test, TestingModule } from "@nestjs/testing";
import { FactService } from "../fact.service";
import { startOfValidity, statedTimestamp } from "../start-of-validity";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { UIDService } from "../../uid/uid.service";
import { QueryService } from "../../query/query.service";
import { EntityService } from "../../entity/entity.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { ValidationService } from "../../validation/validation.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { KindsService } from "../../kinds/kinds.service";

/**
 * #1453: `effective_from` and `latest_update` are timestamptz since
 * migration 036, so a stated value reaches Postgres only when it is a date,
 * and no query compares them with text.
 */
describe("fact date columns (#1453)", () => {
  const NOW = "2026-11-30T12:00:00.000Z";

  it("statedTimestamp reads an ISO date, a date-time with an offset and a Date as ISO text", () => {
    expect(statedTimestamp("1996-01-25")).toBe("1996-01-25T00:00:00.000Z");
    expect(statedTimestamp("2024-02-29")).toBe("2024-02-29T00:00:00.000Z");
    expect(statedTimestamp("2023-12-12T21:25:00.000Z")).toBe(
      "2023-12-12T21:25:00.000Z",
    );
    expect(statedTimestamp("2023-12-12T21:25:00+02:00")).toBe(
      "2023-12-12T19:25:00.000Z",
    );
    // Postgres's own text for a timestamptz
    expect(statedTimestamp("2026-03-22 20:31:42.295816+00")).toBe(
      "2026-03-22T20:31:42.295Z",
    );
    expect(statedTimestamp("2026-03-22 20:31:42-0530")).toBe(
      "2026-03-23T02:01:42.000Z",
    );
    expect(statedTimestamp(new Date("2001-01-01T00:00:00.000Z"))).toBe(
      "2001-01-01T00:00:00.000Z",
    );
  });

  it("statedTimestamp puts a date or date-time with no offset on UTC", () => {
    const zone = process.env.TZ;
    try {
      for (const tz of ["UTC", "Pacific/Auckland", "America/Los_Angeles"]) {
        process.env.TZ = tz;
        expect(statedTimestamp("1999-05-04")).toBe("1999-05-04T00:00:00.000Z");
        expect(statedTimestamp("1999-05-04T23:30:00")).toBe(
          "1999-05-04T23:30:00.000Z",
        );
        expect(statedTimestamp("1999-05-04 23:30")).toBe(
          "1999-05-04T23:30:00.000Z",
        );
      }
    } finally {
      process.env.TZ = zone;
    }
  });

  it("statedTimestamp answers null for text, an impossible day, an empty string and a non-string", () => {
    for (const value of [
      "ISO 1998:1998 definition 4.30.050",
      "with L = length of cylinder and r = radius of circular cross section.",
      "2023-02-31",
      "2023-13-01",
      "2023-04-31T10:00:00Z",
      "2023-01-01T25:00:00Z",
      "0000-01-01",
      "25-Jan-96",
      "",
      "   ",
      null,
      undefined,
      19960125,
      {},
      new Date("not a date"),
    ]) {
      expect([value, statedTimestamp(value)]).toEqual([value, null]);
    }
  });

  it("startOfValidity ignores a stated start that is not a date and falls back to the rule", () => {
    for (const stated of ["not a date", "2023-02-31", "", 12]) {
      expect(
        startOfValidity({ rel_type_uid: "1146", effective_from: stated }, NOW),
      ).toBe(NOW);
      expect(
        startOfValidity({ rel_type_uid: "1225", effective_from: stated }, NOW),
      ).toBeNull();
    }
    expect(
      startOfValidity(
        { rel_type_uid: "1225", effective_from: "1999-05-04" },
        NOW,
      ),
    ).toBe("1999-05-04T00:00:00.000Z");
  });

  /** A FactService over one stored fact, recording the UPDATE it sends */
  const editingService = async () => {
    const stored = {
      fact_uid: "555",
      lh_object_uid: "1000000001",
      rel_type_uid: "5935",
      rh_object_uid: "1000000002",
      partial_definition: "Old definition",
      collection_uid: "500",
      effective_from: new Date("1999-05-04T00:00:00.000Z"),
      latest_update: new Date("2001-01-01T00:00:00.000Z"),
      updated_at: "2026-10-21",
    };
    const execQuery = jest.fn(async (sql: string, params: any[]) => {
      if (!String(sql).includes("UPDATE facts")) return [];
      const after: Record<string, any> = { ...stored };
      for (const [, column, index] of String(sql).matchAll(
        /(\w+) = \$(\d+)/g,
      )) {
        after[column] = params[Number(index) - 1];
      }
      return [after];
    });
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        { provide: GraphServicePg, useValue: { execQuery } },
        { provide: CacheService, useValue: { reconcile: jest.fn() } },
        { provide: UIDService, useValue: {} },
        { provide: QueryService, useValue: {} },
        { provide: EntityService, useValue: {} },
        {
          provide: GellishBaseService,
          useValue: {
            _getFactInternal: jest.fn(async () => stored),
            getNames: jest.fn(async () => []),
          },
        },
        { provide: ValidationService, useValue: {} },
        { provide: ThingChangeBus, useValue: { factChanged: jest.fn() } },
      ],
    }).compile();
    const updateCall = () =>
      execQuery.mock.calls.find(([sql]) =>
        String(sql).includes("UPDATE facts"),
      );
    return { factService: module.get(FactService), execQuery, updateCall };
  };

  it("an in-process edit writes null or an empty string in a date column as NULL, a date as ISO text and leaves unreadable text alone", async () => {
    const { factService, execQuery, updateCall } = await editingService();
    await factService.upsertFact(
      "555",
      { effective_from: "", latest_update: null },
      null,
    );
    let [sql, params] = updateCall();
    expect(sql).toContain("effective_from = $2, latest_update = $3");
    expect(params).toEqual(["555", null, null]);

    execQuery.mockClear();
    await factService.upsertFact(
      "555",
      { effective_from: "1999-05-04", latest_update: "2026-11-29 10:00:00+01" },
      null,
    );
    [sql, params] = updateCall();
    expect(params).toEqual([
      "555",
      "1999-05-04T00:00:00.000Z",
      "2026-11-29T09:00:00.000Z",
    ]);

    execQuery.mockClear();
    await factService.upsertFact(
      "555",
      { effective_from: "not a date", partial_definition: "New" },
      null,
    );
    [sql, params] = updateCall();
    expect(sql).not.toContain("effective_from");
    expect(params).toEqual(["555", "New"]);

    // Only unreadable text: nothing to write, the stored row answers
    execQuery.mockClear();
    await factService.upsertFact("555", { latest_update: "2023-02-31" }, null);
    expect(updateCall()).toBeUndefined();
  });

  it("findFactByTripletAndField no longer matches on the two date columns", async () => {
    const graph = Object.create(GraphServicePg.prototype) as GraphServicePg;
    for (const column of ["effective_from", "latest_update"]) {
      await expect(
        graph.findFactByTripletAndField("1", "2", column, "1999-05-04", []),
      ).rejects.toThrow(`Invalid field name for fact lookup: ${column}`);
    }
  });

  it("the facts list sorts by latest update with undated rows last", () => {
    const kinds = new KindsService({} as any);
    const order = (field: string, dir: string) =>
      (kinds as any).buildOrderByClause(field, dir);
    expect(order("latest_update", "DESC")).toBe(
      "ORDER BY latest_update DESC NULLS LAST",
    );
    expect(order("latest_update", "ASC")).toBe(
      "ORDER BY latest_update ASC NULLS LAST",
    );
    // A UID column sorts by length, then text (#29): 999 before 1000.
    expect(order("fact_uid", "ASC")).toBe(
      'ORDER BY length(fact_uid), fact_uid COLLATE "C"',
    );
  });
});
