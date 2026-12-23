import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { GraphServicePg } from "../src/graph/graph.service.pg";
import { CacheService } from "../src/cache/cache.service";
import { GellishBaseService } from "../src/gellish-base/gellish-base.service";
import { LinearizationService } from "../src/linearization/linearization.service";
import { ValidationService } from "../src/validation/validation.service";
import { EntityRetrievalService } from "../src/entity-retrieval/entity-retrieval.service";
import { e2ePool, e2eRedis } from "../test/e2e/harness";
import { Uid } from "@relica/types";

describe("Role relations on Gellish 2020 — content check (#16)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let gellishBaseService: GellishBaseService;
  let validationService: ValidationService;

  const ANYTHING = "730000";
  const CHAIRMAN = "640100";
  const CLASSIFICATION = "1225";
  const KNOWN_UNGRANTED = ["6458", "6470", "790378", "990157"];

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis({ lazyConnect: true });
    await pgPool.query("SELECT 1");
    await redis.connect();

    graphService = new GraphServicePg(new ConfigService());
    await graphService.execQuery("SELECT 1");
    const linearizationService = new LinearizationService(
      graphService,
      null as any,
    );
    const cacheService = new CacheService(redis, linearizationService);
    gellishBaseService = new GellishBaseService(graphService, cacheService);
    (linearizationService as any).gellishBaseService = gellishBaseService;
    validationService = new ValidationService(
      new EntityRetrievalService(cacheService, graphService, null as any),
      gellishBaseService,
    );
  }, 30000);

  afterAll(async () => {
    await (graphService as any)?.pgPool?.end?.();
    redis?.disconnect();
    await pgPool?.end();
  });

  const playersOf = (role: Uid) =>
    gellishBaseService._getPossibleRolePlayersInternal(role);

  it("2850's own roles, 5954 and 5955, are playable by anything", async () => {
    for (const role of ["5954", "5955"]) {
      const rows = await playersOf(role);
      expect(rows.map((r: any) => r.lh_object_uid)).toContain(ANYTHING);
      expect(rows.every((r: any) => r.rh_object_uid === role)).toBe(true);
    }
  });

  it("chairman's walk answers grants, player on the left and a level of its chain on the right", async () => {
    const rows = await playersOf(CHAIRMAN);
    expect(rows.length).toBeGreaterThan(0);
    const { rows: lineage } = await pgPool.query(
      `WITH RECURSIVE up(uid) AS (
         SELECT $1::text COLLATE "C"
         UNION
         SELECT f.rh_object_uid FROM facts f JOIN up ON f.lh_object_uid = up.uid
          WHERE f.rel_type_uid = '1146')
       SELECT uid FROM up`,
      [CHAIRMAN],
    );
    const levels = new Set(lineage.map((r) => r.uid));
    for (const row of rows) {
      expect(levels.has(row.rh_object_uid)).toBe(true);
      expect(levels.has(row.lh_object_uid)).toBe(false);
    }
  });

  it("1225 resolves its two roles on itself", async () => {
    const roles = await gellishBaseService.getRequiredRoles(CLASSIFICATION);
    expect(roles.role1).toMatchObject({
      uid: "3821",
      definedOn: CLASSIFICATION,
    });
    expect(roles.role2).toMatchObject({
      uid: "3822",
      definedOn: CLASSIFICATION,
    });
  });

  it("refuses a fact whose relation has no required role, without throwing", async () => {
    const { rows } = await pgPool.query(
      `SELECT f.* FROM facts f
        WHERE NOT EXISTS (
          SELECT 1 FROM facts r
           WHERE r.lh_object_uid = f.rel_type_uid
             AND r.rel_type_uid IN ('5944', '5945', '1146'))
          AND f.rel_type_uid NOT IN ('1146', '1225', '1726')
        LIMIT 5`,
    );
    for (const fact of rows) {
      const result = await validationService.simpleValidateBinaryFact(
        fact,
        null,
      );
      expect(result.isValid).toBe(false);
      expect(result.message).toContain(fact.rel_type_uid);
    }
  });

  it("every role 5944/5945 name has a grant on its chain, but the four known ones", async () => {
    const { rows } = await pgPool.query(
      `SELECT DISTINCT rh_object_uid AS uid FROM facts
        WHERE rel_type_uid IN ('5944', '5945')`,
    );
    expect(rows.length).toBeGreaterThan(900);
    const ungranted: Uid[] = [];
    for (const { uid } of rows) {
      if ((await playersOf(uid)).length === 0) ungranted.push(uid);
    }
    expect(ungranted.sort()).toEqual(KNOWN_UNGRANTED);
  }, 300000);
});
