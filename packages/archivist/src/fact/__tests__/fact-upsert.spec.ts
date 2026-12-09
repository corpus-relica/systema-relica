import { Test, TestingModule } from "@nestjs/testing";
import {
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { UIDService } from "../../uid/uid.service";
import { QueryService } from "../../query/query.service";
import { EntityService } from "../../entity/entity.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { ValidationService } from "../../validation/validation.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";
import { Uid } from "@relica/types";

/**
 * FactService.upsertFact is the one fact update (#1051): it decides on the
 * fact's stored collection (and the target, on a move) before writing, and
 * writes only real columns.
 *
 * Own collection 500 is writable; public collection 600 is visible only;
 * collection 700 is unseen.
 */
const OWN = "500";
const OTHER_OWN = "510";
const PUBLIC = "600";
const HIDDEN = "700";

const userScope: DeleteScope = {
  visibleCollections: [OWN, OTHER_OWN, PUBLIC],
  writableCollections: [OWN, OTHER_OWN],
  isAdmin: false,
};
const adminScope: DeleteScope = { ...userScope, isAdmin: true };

/** Stored rows by fact UID, as `SELECT *` returns them. */
const row = (fact_uid: Uid, collection_uid: unknown) => ({
  fact_uid: String(fact_uid),
  lh_object_uid: "1000000001",
  lh_object_name: "Original Name",
  rel_type_uid: "5935",
  rh_object_uid: "1000000002",
  partial_definition: "Old definition",
  full_definition: "",
  collection_uid,
  collection_name: "",
  author: "hugo",
  updated_at: "2026-10-21",
});

describe("FactService.upsertFact (#1051)", () => {
  let factService: FactService;
  let stored: Map<Uid, any>;
  let execQuery: jest.Mock;
  let changes: { factChanged: jest.Mock };
  let reconcile: jest.Mock;

  const updateCall = () =>
    execQuery.mock.calls.find(([sql]) => String(sql).includes("UPDATE facts"));

  beforeEach(async () => {
    stored = new Map([
      [111, row("111", String(OWN))],
      [222, row("222", String(PUBLIC))],
      [333, row("333", String(HIDDEN))],
      [444, row("444", null)],
    ]);
    // The UPDATE answers the stored row with the new values.
    execQuery = jest.fn(async (sql: string, params: any[]) => {
      if (!String(sql).includes("UPDATE facts")) return [];
      const before = stored.get(params[0]);
      if (!before) return [];
      const columns = [...String(sql).matchAll(/(\w+) = \$(\d+)/g)];
      const after = { ...before };
      for (const [, column, index] of columns) {
        after[column] = params[Number(index) - 1];
      }
      return [after];
    });
    changes = { factChanged: jest.fn() };
    reconcile = jest.fn();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        { provide: GraphServicePg, useValue: { execQuery } },
        { provide: CacheService, useValue: { reconcile } },
        { provide: UIDService, useValue: {} },
        { provide: QueryService, useValue: {} },
        { provide: EntityService, useValue: {} },
        {
          provide: GellishBaseService,
          useValue: {
            _getFactInternal: jest.fn(async (uid: Uid) => stored.get(uid)),
            getNames: jest.fn(async (uid: Uid) =>
              uid === OTHER_OWN ? ["Hugo's Notes"] : [],
            ),
          },
        },
        { provide: ValidationService, useValue: {} },
        { provide: ThingChangeBus, useValue: changes },
      ],
    }).compile();

    factService = module.get(FactService);
  });

  it("updates a fact in a collection the caller may write", async () => {
    const result = await factService.upsertFact(
      "111",
      { lh_object_name: "Updated Name", partial_definition: "New definition" },
      userScope,
    );

    const [sql, params] = updateCall();
    expect(sql).toContain("lh_object_name = $2, partial_definition = $3");
    expect(params).toEqual([111, "Updated Name", "New definition"]);
    expect(result.partial_definition).toBe("New definition");
    expect(changes.factChanged).toHaveBeenCalledTimes(1);
    expect(reconcile).toHaveBeenCalled();
  });

  it("refuses a user a global fact, and a fact in a collection they only read", async () => {
    for (const uid of [444, 222]) {
      await expect(
        factService.upsertFact(uid, { partial_definition: "x" }, userScope),
      ).rejects.toThrow(UPDATE_DENIED_MESSAGE);
    }
    expect(updateCall()).toBeUndefined();
    expect(changes.factChanged).not.toHaveBeenCalled();
  });

  it("lets an admin update a global fact", async () => {
    await factService.upsertFact(
      "444",
      { partial_definition: "x" },
      adminScope,
    );
    expect(updateCall()).toBeDefined();
  });

  it("answers a fact the caller can't see like a missing one", async () => {
    for (const uid of [333, 99999]) {
      await expect(
        factService.upsertFact(uid, { partial_definition: "x" }, adminScope),
      ).rejects.toThrow(`Fact ${uid} not found`);
    }
    expect(updateCall()).toBeUndefined();
  });

  it("refuses a user's move into global before writing", async () => {
    await expect(
      factService.upsertFact("111", { collection_uid: 0 }, userScope),
    ).rejects.toThrow(UPDATE_DENIED_MESSAGE);
    expect(updateCall()).toBeUndefined();
  });

  it("moves a fact with the target's name, never the caller's", async () => {
    await factService.upsertFact(
      "111",
      { collection_uid: OTHER_OWN, collection_name: "Everyone's Facts" },
      userScope,
    );

    const [sql, params] = updateCall();
    expect(sql).toContain("collection_uid = $2, collection_name = $3");
    expect(params).toEqual([111, OTHER_OWN, "Hugo's Notes"]);
  });

  it("writes only real columns, so a crafted key can't move a fact", async () => {
    await factService.upsertFact(
      "111",
      {
        partial_definition: "x",
        userId: 36,
        [`collection_uid = ${PUBLIC}, author`]: "me",
      },
      userScope,
    );

    const [sql, params] = updateCall();
    expect(sql).not.toContain("collection_uid");
    expect(params).toEqual([111, "x"]);
  });

  it("writes nothing when nothing writable changes", async () => {
    const result = await factService.upsertFact(
      "111",
      { collection_uid: OWN, userId: 36 },
      userScope,
    );

    expect(updateCall()).toBeUndefined();
    expect(changes.factChanged).not.toHaveBeenCalled();
    expect(result.fact_uid).toBe("111");
  });

  it("refuses an update with no fields at all", async () => {
    await expect(factService.upsertFact("111", {}, null)).rejects.toThrow(
      "No fields to update",
    );
  });

  it("lets an internal (null) caller update anything", async () => {
    await factService.upsertFact("333", { partial_definition: "x" }, null);
    expect(updateCall()).toBeDefined();
  });

  describe("upsertFactsBatch", () => {
    it("refuses the whole batch on one denial, writing nothing", async () => {
      await expect(
        factService.upsertFactsBatch(
          [
            { fact_uid: "111", partial_definition: "a" },
            { fact_uid: "222", partial_definition: "b" },
          ],
          userScope,
        ),
      ).rejects.toThrow(UPDATE_DENIED_MESSAGE);
      expect(updateCall()).toBeUndefined();
    });

    it("lists a missing or unseen fact as failed, next to the successes", async () => {
      const result = await factService.upsertFactsBatch(
        [
          { fact_uid: "111", partial_definition: "a" },
          { fact_uid: "99999", partial_definition: "b" },
          { fact_uid: "333", partial_definition: "c" },
        ],
        userScope,
      );

      expect(result.successful.map((fact) => Number(fact.fact_uid))).toEqual([
        111,
      ]);
      expect(result.failed).toEqual([
        { fact_uid: "99999", error: "Fact 99999 not found" },
        { fact_uid: "333", error: "Fact 333 not found" },
      ]);
    });
  });

  // #1452: the wire rule (fact/wire-columns.ts) lives in the handlers, not
  // here, so in-process writers (method steps, method authoring) still set
  // a fact's history columns, a history status included.
  it("still writes a successor, start, latest update and history status for an in-process caller (#1452)", async () => {
    stored.set("555", {
      ...row("555", String(OWN)),
      approval_status: "accepted",
      successor_uid: null,
      effective_from: null,
      latest_update: "2026-10-21T00:00:00.000Z",
      created_at: "2026-10-21T00:00:00.000Z",
    });
    const history = {
      successor_uid: "2000000777",
      effective_from: "1999-05-04T00:00:00.000Z",
      latest_update: "2026-11-29T12:00:00.000Z",
      approval_status: "replaced",
    };

    for (const scope of [null, userScope]) {
      execQuery.mockClear();
      const result = await factService.upsertFact("555", history, scope);

      const [sql, params] = updateCall();
      for (const column of Object.keys(history)) {
        expect(sql).toContain(`${column} = $`);
      }
      expect(params).toEqual(
        expect.arrayContaining([
          2000000777,
          "1999-05-04T00:00:00.000Z",
          "2026-11-29T12:00:00.000Z",
          "replaced",
        ]),
      );
      expect(result).toMatchObject(history);
    }
  });
});
