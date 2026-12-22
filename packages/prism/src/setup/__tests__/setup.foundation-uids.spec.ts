import { SetupService } from "../setup.service";

/**
 * Setup's foundation step on text UIDs (#34): every UID it sends Postgres
 * or Archivist is text, its queries bind UIDs as parameters (a text column
 * refuses `rel_type_uid = 1146`), and the old step that turned collection 0
 * into NULL is gone (the loader refuses 0; an empty collection is NULL).
 */
describe("SetupService: the foundation entities on text UIDs (#34)", () => {
  const spies: jest.SpyInstance[] = [];

  beforeEach(() => {
    spies.push(
      jest.spyOn(console, "log").mockImplementation(() => undefined),
      jest.spyOn(console, "error").mockImplementation(() => undefined),
    );
  });

  afterEach(() => {
    spies.splice(0).forEach((spy) => spy.mockRestore());
  });

  /**
   * A Postgres stub that answers the foundation's reads. `existing` says
   * whether the personal-collection kind and "public fact collections" are
   * already there; seeded collections are 1049 and 1000000000, and 1049 is
   * already registered as public.
   */
  function serviceWith(existing: boolean) {
    const queries: { sql: string; params: unknown[] }[] = [];
    const postgres = {
      query: jest.fn(async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        if (sql.includes("'personal collection of facts'")) {
          return { rows: existing ? [{ lh_object_uid: "1000000500" }] : [] };
        }
        if (sql.includes("'public fact collections'")) {
          return { rows: existing ? [{ lh_object_uid: "1000000501" }] : [] };
        }
        if (sql.includes("SELECT DISTINCT f.collection_uid")) {
          return {
            rows: [
              { collection_uid: "1049" },
              { collection_uid: "1000000000" },
            ],
          };
        }
        if (sql.includes("AND rh_object_uid = $2") && params.length === 2) {
          return { rows: [{ lh_object_uid: "1049" }] };
        }
        return { rows: [{ lh_object_name: "Marc's Facts" }] };
      }),
    };
    const archivist = {
      isConnected: jest.fn(() => true),
      connect: jest.fn(),
      calibrateTempUIDCounters: jest.fn().mockResolvedValue({}),
      createKind: jest.fn().mockResolvedValue({ lh_object_uid: "1000000600" }),
      createIndividual: jest
        .fn()
        .mockResolvedValue({ fact: { lh_object_uid: "1000000601" } }),
      createFact: jest.fn().mockResolvedValue({}),
    };
    const service = new SetupService(
      postgres as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      archivist as any,
      {} as any,
    );
    const run = () => (service as any).createFoundationEntities();
    return { run, queries, archivist };
  }

  const NUMBER_LITERAL_ON_A_UID_COLUMN = /_uid\s*(=|<>|!=|<|>|IN)\s*\(?\s*\d/i;

  it.each([
    ["on a fresh install", false],
    ["when the foundation is already there", true],
  ])("binds every UID as text %s", async (_when, existing) => {
    const { run, queries } = serviceWith(existing);
    await run();

    expect(queries.length).toBeGreaterThan(0);
    for (const { sql, params } of queries) {
      expect([sql, NUMBER_LITERAL_ON_A_UID_COLUMN.test(sql)]).toEqual([
        sql,
        false,
      ]);
      for (const param of params) {
        expect([sql, typeof param]).toEqual([sql, "string"]);
      }
    }
  });

  it("no longer rewrites collection 0 to NULL", async () => {
    const { run, queries } = serviceWith(true);
    await run();
    expect(queries.some(({ sql }) => /UPDATE facts/i.test(sql))).toBe(false);
  });

  it("asks Archivist for the kind and the individual with text UIDs", async () => {
    const { run, archivist } = serviceWith(false);
    await run();

    expect(archivist.createKind).toHaveBeenCalledWith(
      "970178",
      "collection of ideas",
      "personal collection of facts",
      expect.any(String),
      expect.anything(),
    );
    expect(archivist.createIndividual).toHaveBeenCalledWith(
      "1330",
      "collection of individual things",
      "public fact collections",
      expect.any(String),
      null,
      expect.anything(),
    );
  });

  it("registers each seeded collection not yet public with text UIDs and no collection", async () => {
    const { run, archivist } = serviceWith(false);
    await run();

    // 1049 is already an element; only 1000000000 is registered
    expect(archivist.createFact).toHaveBeenCalledTimes(1);
    expect(archivist.createFact).toHaveBeenCalledWith(
      expect.objectContaining({
        lh_object_uid: "1000000000",
        rel_type_uid: "1227",
        rh_object_uid: "1000000601",
        collection_uid: null,
      }),
    );
  });

  it("registers each collection as one that setup can see", async () => {
    const { run, archivist } = serviceWith(false);
    await run();

    expect(
      archivist.createFact.mock.calls.map(([f]: any[]) => f.callerScope),
    ).toEqual([
      {
        visibleCollections: ["1000000000"],
        writableCollections: [],
        isAdmin: true,
      },
    ]);
  });
});
