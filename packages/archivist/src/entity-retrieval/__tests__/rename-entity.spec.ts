import { EntityRetrievalService } from "../entity-retrieval.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";

/**
 * Unit tests for EntityRetrievalService.renameEntity (#833).
 *
 * The pg client is mocked, so these verify the TRANSACTION SHAPE and the
 * load-bearing invariant: every UPDATE is filtered by a UID column = $1 (param
 * = the entity UID, NOT the old name string), which is what makes the rename
 * homonym-safe. No live DB required. The caller rules (#1074) are covered by
 * rename-entity-scope.spec.ts; these run as an internal (null-scope) caller.
 */
describe("EntityRetrievalService.renameEntity (#833)", () => {
  const NAME_COLUMNS = [
    "lh_object_name",
    "rh_object_name",
    "rel_type_name",
    "lh_role_name",
    "rh_role_name",
    "uom_name",
    "lh_context_name",
    "validity_context_name",
  ];

  // The 1980 cone as the cache answers it (descendants only; coneOf adds 1980).
  const FAMILY_BELOW_1980 = [
    "1981",
    "1982",
    "1983",
    "1984",
    "1985",
    "1986",
    "5522",
    "5523",
  ];
  const NAME_FAMILY = ["1980", ...FAMILY_BELOW_1980];

  let queries: Array<{ sql: string; params: any[] }>;
  let mockClient: any;
  let mockGraphService: any;
  let mockCacheService: any;
  let service: EntityRetrievalService;
  let thingChanges: ThingChangeBus;

  const buildClient = (
    queryImpl?: (sql: string, params?: any[]) => Promise<any>,
  ) => {
    queries = [];
    mockClient = {
      query: jest.fn((sql: string, params?: any[]) => {
        queries.push({ sql, params: params ?? [] });
        if (queryImpl) return queryImpl(sql, params);
        if (/^\s*UPDATE/i.test(sql)) return Promise.resolve({ rowCount: 2 });
        return Promise.resolve({ rows: [] });
      }),
      release: jest.fn(),
    };
    mockGraphService = { getClient: jest.fn().mockResolvedValue(mockClient) };
    // A rename WRITES no cache (#1044); it only READS the 1980 naming
    // family's cone (#1450). Any other cache call would throw.
    mockCacheService = {
      allDescendantsOf: jest.fn().mockResolvedValue(FAMILY_BELOW_1980),
    };
    thingChanges = new ThingChangeBus();
    service = new EntityRetrievalService(
      mockCacheService,
      mockGraphService,
      {} as any, // factService — unused by renameEntity
      undefined,
      thingChanges,
    );
  };

  const updateQueries = () =>
    queries.filter((q) => /UPDATE facts/i.test(q.sql));

  it("updates every UID-paired name column in one committed transaction", async () => {
    buildClient();

    const res = await service.renameEntity("42", "new name", null);

    expect(res.success).toBe(true);
    expect(res.entity_uid).toBe("42");
    expect(res.new_name).toBe("new name");
    // 8 columns × rowCount 2
    expect(updateQueries()).toHaveLength(NAME_COLUMNS.length);
    expect(res.updatedRowCount).toBe(NAME_COLUMNS.length * 2);

    expect(queries[0].sql).toMatch(/BEGIN/);
    expect(queries.some((q) => /COMMIT/.test(q.sql))).toBe(true);
    expect(queries.some((q) => /ROLLBACK/.test(q.sql))).toBe(false);
    expect(mockClient.release).toHaveBeenCalledTimes(1);

    // Every targeted name column is covered exactly once
    for (const col of NAME_COLUMNS) {
      expect(updateQueries().some((q) => q.sql.includes(`SET ${col} =`))).toBe(
        true,
      );
    }
  });

  it("filters strictly by UID (homonym-safe) — never by the old name string", async () => {
    buildClient();

    await service.renameEntity("99", "X", null);

    for (const q of updateQueries()) {
      // filter params are the entity UID + the new name only (and, on the
      // lh pass, the naming family, #1450) — the old string never enters the
      // WHERE clause, so same-named different-UID entities are untouched.
      const expected = q.sql.includes("SET lh_object_name =")
        ? ["99", "X", NAME_FAMILY]
        : ["99", "X"];
      expect(q.params).toEqual(expected);
      expect(q.sql).toMatch(/WHERE\s+\w+ = \$1/);
      const where = q.sql.slice(q.sql.search(/WHERE/));
      // No name column is compared with a parameter (the old name can't be
      // one); the only name comparison allowed is 5523's fixed phrase.
      expect(where).not.toMatch(/name\s*=\s*\$/i);
      expect(
        where.replace(/rel_type_name = 'is symbolised by'/g, ""),
      ).not.toMatch(/name\s*=/i);
    }
  });

  describe("naming facts (#1450)", () => {
    const update = (col: string) =>
      updateQueries().find((q) => q.sql.includes(`SET ${col} =`));

    it("the lh-name pass skips self-referential rows of every naming relation, not only 1981 and 1986", async () => {
      buildClient();

      await service.renameEntity("42", "new name", null);

      // A self-referential row of the 1980 family holds an ALIAS in
      // lh_object_name (synonym, abbreviation, code, noun or active form,
      // inverse phrase, …), not the thing's name, so it must survive.
      const lh = update("lh_object_name");
      expect(lh).toBeDefined();
      expect(mockCacheService.allDescendantsOf).toHaveBeenCalledWith("1980");
      expect(lh!.params).toEqual(["42", "new name", NAME_FAMILY]);
      expect(lh!.sql).toMatch(
        /AND NOT \(lh_object_uid = rh_object_uid AND rel_type_uid = ANY\(\$3::text\[\]\)/,
      );
      expect(lh!.sql).not.toMatch(/IN \('?1981'?, '?1986'?\)/);

      // No other pass is given the family: only the lh column holds aliases.
      for (const q of updateQueries()) {
        if (q === lh) continue;
        expect(q.sql).not.toMatch(/\$3/);
      }
    });

    it("a 5523 row is decided by its phrase: 'is symbolised by' updates the left name only, 'is a symbol for' the right name only", async () => {
      buildClient();

      await service.renameEntity("42", "new name", null);

      // "megaohm is symbolised by Mohm": the thing's name is on the LEFT and
      // the symbol on the right (the library's rows, nameTextOf's rule), so
      // the lh pass does not skip the row and the rh pass does.
      const symbolisedBy =
        /NOT \(rel_type_uid = '5523' AND rel_type_name = 'is symbolised by'\)/;
      expect(update("lh_object_name")!.sql).toMatch(symbolisedBy);
      expect(update("rh_object_name")!.sql).toMatch(
        /AND NOT \(lh_object_uid = rh_object_uid AND rel_type_uid = '5523' AND rel_type_name = 'is symbolised by'\)/,
      );
      // "Mohm is a symbol for megaohm" (the Add Name form): the symbol is on
      // the left, so the lh pass skips it like any other naming row (5523 is
      // in the family) and the rh pass, which excludes only the other
      // reading, updates the thing's name on the right.
      expect(update("rh_object_name")!.sql).not.toMatch(/is a symbol for/);
      expect(update("rh_object_name")!.sql).not.toMatch(/\$3/);

      // Every other column is unconditional.
      for (const q of updateQueries()) {
        if (q === update("lh_object_name") || q === update("rh_object_name"))
          continue;
        expect(q.sql).not.toMatch(/AND NOT/);
      }
    });
  });

  it("announces each fact it rewrote and which name columns got the new name (#1377)", async () => {
    // fact 12 names the entity on both sides; fact 13 measures in it.
    const returned: Record<string, string[]> = {
      lh_object_name: ["11", "12"],
      rh_object_name: ["12"],
      uom_name: ["13"],
    };
    buildClient((sql) => {
      const column = /SET (\w+) =/.exec(sql)?.[1];
      if (!/^\s*UPDATE/i.test(sql) || !column)
        return Promise.resolve({ rows: [] });
      const rows = (returned[column] ?? []).map((fact_uid) => ({ fact_uid }));
      return Promise.resolve({ rows, rowCount: rows.length });
    });
    const listener = jest.fn();
    thingChanges.onChange(listener);

    await service.renameEntity("42", "Richard Jones", null);

    for (const q of updateQueries())
      expect(q.sql).toMatch(/RETURNING fact_uid/);
    expect(listener.mock.calls.map(([change]) => change)).toEqual([
      {
        kind: "entity-renamed",
        uid: "42",
        name: "Richard Jones",
        changes: [
          { fact_uid: "11", set: { lh_object_name: "Richard Jones" } },
          {
            fact_uid: "12",
            set: {
              lh_object_name: "Richard Jones",
              rh_object_name: "Richard Jones",
            },
          },
          { fact_uid: "13", set: { uom_name: "Richard Jones" } },
        ],
      },
    ]);
  });

  it("rolls back and reports failure on a mid-transaction error (no cache clear)", async () => {
    buildClient((sql) => {
      if (/^\s*UPDATE/i.test(sql)) {
        return Promise.reject(new Error("boom"));
      }
      return Promise.resolve({ rows: [] });
    });

    const listener = jest.fn();
    thingChanges.onChange(listener);

    const res = await service.renameEntity("42", "X", null);

    expect(res.success).toBe(false);
    expect(res.error).toContain("boom");
    expect(listener).not.toHaveBeenCalled();
    expect(queries.some((q) => /ROLLBACK/.test(q.sql))).toBe(true);
    expect(queries.some((q) => /COMMIT/.test(q.sql))).toBe(false);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });
});
