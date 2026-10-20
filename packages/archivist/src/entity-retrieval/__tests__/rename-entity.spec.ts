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
    // A rename touches no cache (#1044): any cache call would throw.
    mockCacheService = {};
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

    const res = await service.renameEntity(42, "new name", null);

    expect(res.success).toBe(true);
    expect(res.entity_uid).toBe(42);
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

    await service.renameEntity(99, "X", null);

    for (const q of updateQueries()) {
      // filter param is the entity UID + the new name only — the old string
      // never enters the WHERE clause, so same-named different-UID entities are
      // untouched.
      expect(q.params).toEqual([99, "X"]);
      expect(q.sql).toMatch(/WHERE\s+\w+ = \$1/);
      expect(q.sql).not.toMatch(/WHERE[\s\S]*name\s*=/i);
    }
  });

  it("preserves authored phrases: the lh-name pass excludes self-referential 1981/1986 rows (#892)", async () => {
    buildClient();

    await service.renameEntity(42, "new name", null);

    // The lh_object_name UPDATE must skip synonym/inverse-phrase facts — the
    // self-referential 1981/1986 shape (#872) stores the AUTHORED phrase in
    // lh_object_name, which is not the entity's name and must survive rename.
    const lhUpdate = updateQueries().find((q) =>
      q.sql.includes("SET lh_object_name ="),
    );
    expect(lhUpdate).toBeDefined();
    expect(lhUpdate!.sql).toMatch(
      /AND NOT \(rel_type_uid IN \(1981, 1986\) AND lh_object_uid = rh_object_uid\)/,
    );

    // Every OTHER name-column UPDATE is unconditional — in particular the
    // rh pair still refreshes rh_object_name on those same phrase rows (the
    // canonical-name slot), keeping the phrase fact's canonical side current.
    for (const q of updateQueries()) {
      if (q === lhUpdate) continue;
      expect(q.sql).not.toMatch(/1981/);
    }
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

    await service.renameEntity(42, "Richard Jones", null);

    for (const q of updateQueries())
      expect(q.sql).toMatch(/RETURNING fact_uid/);
    expect(listener.mock.calls.map(([change]) => change)).toEqual([
      {
        kind: "entity-renamed",
        uid: 42,
        name: "Richard Jones",
        changes: [
          { fact_uid: 11, set: { lh_object_name: "Richard Jones" } },
          {
            fact_uid: 12,
            set: {
              lh_object_name: "Richard Jones",
              rh_object_name: "Richard Jones",
            },
          },
          { fact_uid: 13, set: { uom_name: "Richard Jones" } },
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

    const res = await service.renameEntity(42, "X", null);

    expect(res.success).toBe(false);
    expect(res.error).toContain("boom");
    expect(listener).not.toHaveBeenCalled();
    expect(queries.some((q) => /ROLLBACK/.test(q.sql))).toBe(true);
    expect(queries.some((q) => /COMMIT/.test(q.sql))).toBe(false);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });
});
