import { Client } from "pg";
import { config } from "dotenv";
import { resolve } from "path";
import { performance } from "perf_hooks";
import {
  ENTITY_METADATA_DEPTH_QUERY,
  ENTITY_METADATA_QUERY,
} from "../entity-metadata.query";
import { GellishBaseService } from "../gellish-base.service";
import { Uid } from "@relica/types";

// Explicit opt-in: uses a connection-local temporary facts table, never live facts.
const postgresDescribe =
  process.env.ENTITY_METADATA_PG_TEST === "1" ? describe : describe.skip;
postgresDescribe("entity metadata PostgreSQL semantics", () => {
  let client: Client;
  let service: GellishBaseService;
  let query: jest.Mock;
  beforeAll(async () => {
    config({ path: resolve(__dirname, "../../../../../.env") });
    config({ path: resolve(__dirname, "../../../../../../.env") });
    client = new Client({
      host: process.env.POSTGRES_HOST || "localhost",
      port: Number(process.env.POSTGRES_PORT || 5432),
      database: process.env.POSTGRES_DB || "postgres",
      user: process.env.POSTGRES_USER || "postgres",
      password: process.env.POSTGRES_PASSWORD || "password",
    });
    await client.connect();
    await client.query(
      "CREATE TEMP TABLE facts (lh_object_uid bigint, rel_type_uid bigint, rh_object_uid bigint, collection_uid bigint)",
    );
    await client.query("SET statement_timeout = '5s'");
    const rows = [
      [730044, 1146, 730000, 10],
      [790229, 1146, 730000, 10],
      [2850, 1146, 730000, 10],
      [160170, 1146, 790229, 10],
      [970002, 1146, 790229, 10],
      [790123, 1146, 2850, 10],
      [193671, 1146, 790123, 10],
      [1, 1146, 730044, 10],
      [2, 1225, 1, 10],
      [3, 1726, 790229, 10],
      [4, 1146, 730000, 10],
      [5, 1146, 6, 10],
      [6, 1146, 970002, 20],
      [7, 1225, 1, 20],
      [8, 1146, 9, 10],
      [9, 1146, 8, 10],
      [9, 1146, 193671, 10],
      [11, 1225, 790229, 10],
      [11, 1225, 970002, 10],
      [12, 1146, 730044, null],
      [13, 1146, 160170, 10],
      [13, 1146, 970002, 10],
      [14, 1225, 193671, 10],
      [14, 1225, 730044, 10],
      [15, 1726, 3, 10],
      // A diamond below physical object: 32 is one step down directly and
      // three steps down through 31 and 30 (#1401).
      [30, 1146, 730044, 10],
      [31, 1146, 30, 10],
      [32, 1146, 31, 10],
      [32, 1146, 730044, 10],
      [33, 1225, 30, 10],
      [33, 1225, 32, 10],
      [34, 1726, 32, 10],
    ];
    for (const row of rows)
      await client.query("INSERT INTO facts VALUES ($1,$2,$3,$4)", row);
    await client.query(
      "INSERT INTO facts SELECT uid, 1225, 1, 10 FROM generate_series(10000,10499) AS uid",
    );
    await client.query("CREATE INDEX ON facts (lh_object_uid, rel_type_uid)");
    await client.query("ANALYZE facts");
    query = jest.fn(
      async (sql, params) => (await client.query(sql, params)).rows,
    );
    service = new GellishBaseService({ execQuery: query } as any, {} as any);
  });
  afterAll(async () => {
    if (client) await client.end();
  });
  beforeEach(() => query.mockClear());
  it("resolves every root with self-inclusion and the universal-root special nature", async () => {
    const uids = [
      "730044",
      "160170",
      "970002",
      "790229",
      "193671",
      "790123",
      "2850",
      "730000",
    ];
    const result = await service.getEntitiesMetadata(uids, ["10"]);
    expect(result.entities.map((e) => e.category)).toEqual([
      "physical-object",
      "role",
      "information",
      "aspect",
      "occurrence",
      "state",
      "relation",
      "anything",
    ]);
    expect(result.entities.map((e) => e.nature)).toEqual([
      "kind",
      "kind",
      "kind",
      "kind",
      "kind",
      "kind",
      "kind",
      "anything",
    ]);
  });
  it("handles individuals, qualifications, anything, multiple inheritance/classifiers and cycles", async () => {
    const result = await service.getEntitiesMetadata(
      ["1", "2", "3", "4", "8", "11", "13", "14", "15", "2"],
      ["10"],
    );
    expect(result.entities.map((e) => [e.uid, e.nature, e.category])).toEqual([
      [1, "kind", "physical-object"],
      [2, "individual", "physical-object"],
      [3, "qualification", "aspect"],
      [4, "kind", "anything"],
      [8, "kind", "occurrence"],
      [11, "individual", "information"],
      [13, "kind", "role"],
      [14, "individual", "physical-object"],
      [15, "qualification", "aspect"],
    ]);
    expect(query).toHaveBeenCalledTimes(1);
  });
  it("scopes defining facts and intermediate edges for two users, including NULL collection behavior", async () => {
    expect(
      (await service.getEntitiesMetadata(["5", "7", "12"], ["10"])).entities,
    ).toEqual([
      { uid: "5", nature: "kind", category: "anything" },
      { uid: "12", nature: "kind", category: "physical-object" },
    ]);
    expect(
      (
        await service.getEntitiesMetadata(["5", "7", "12"], ["10", "20"])
      ).entities.map((e) => e.category),
    ).toEqual(["information", "physical-object", "physical-object"]);
    expect(await service.getEntitiesMetadata(["730000", "12"], [])).toEqual({
      entities: [],
    });
  });
  it("counts the longest visible route to the category root (#1401)", async () => {
    const depths = async (uids: Uid[], scope: Uid[]) =>
      (
        await service.getEntitiesMetadata(uids, scope, { depth: true })
      ).entities.map((e) => [e.uid, e.category, e.depth]);
    expect(
      await depths(
        [
          "730044",
          "160170",
          "193671",
          "730000",
          "1",
          "2",
          "3",
          "4",
          "8",
          "11",
          "13",
          "14",
          "15",
        ],
        ["10"],
      ),
    ).toEqual([
      // Roots and the universal root stand at 0.
      [730044, "physical-object", 0],
      [160170, "role", 0],
      [193671, "occurrence", 0],
      [730000, "anything", 0],
      [1, "physical-object", 1],
      // An individual stands at its kind's depth, a value one below its kind.
      [2, "physical-object", 1],
      [3, "aspect", 1],
      // "anything" is measured to 730000.
      [4, "anything", 1],
      // A cycle on the way up gives no depth.
      [8, "occurrence", undefined],
      [11, "information", 0],
      // A role counts to the role root, not to aspect above it.
      [13, "role", 1],
      [14, "physical-object", 0],
      [15, "aspect", 2],
    ]);
    // The longest route through a diamond; an individual takes its deepest
    // kind; a value stands one below its kind.
    expect(await depths(["30", "31", "32", "33", "34"], ["10"])).toEqual([
      [30, "physical-object", 1],
      [31, "physical-object", 2],
      [32, "physical-object", 3],
      [33, "physical-object", 3],
      [34, "physical-object", 4],
    ]);
    // A middle fact the caller can't see: no route, so no depth.
    expect(await depths(["5"], ["10"])).toEqual([[5, "anything", undefined]]);
    expect(await depths(["5"], ["10", "20"])).toEqual([[5, "information", 2]]);
    expect(
      (await service.getEntitiesMetadata(["1"], ["10"])).entities[0],
    ).not.toHaveProperty("depth");
  });
  it("uses one SQL call for 1 and 500 resolved UIDs", async () => {
    for (const [query_, depth] of [
      [ENTITY_METADATA_QUERY, false],
      [ENTITY_METADATA_DEPTH_QUERY, true],
    ] as const)
      for (const size of [1, 500]) {
        query.mockClear();
        const uids = Array.from({ length: size }, (_, i) => String(i + 10000));
        const start = performance.now();
        const result = await service.getEntitiesMetadata(uids, ["10"], {
          depth,
        });
        const elapsed = performance.now() - start;
        expect(result.entities).toHaveLength(size);
        expect(
          result.entities.every(
            (e) =>
              e.category === "physical-object" &&
              e.depth === (depth ? 1 : undefined),
          ),
        ).toBe(true);
        expect(query).toHaveBeenCalledTimes(1);
        const plan = await client.query(
          "EXPLAIN (ANALYZE, FORMAT JSON) " + query_,
          [uids, [10], [730044, 160170, 970002, 790229, 193671, 790123, 2850]],
        );
        console.info(
          `metadata fixture${depth ? " with depth" : ""}: ${size} UIDs, 1 query, ${elapsed.toFixed(
            2,
          )} ms wall, ${plan.rows[0]["QUERY PLAN"][0]["Execution Time"]} ms SQL`,
        );
      }
  });
});
