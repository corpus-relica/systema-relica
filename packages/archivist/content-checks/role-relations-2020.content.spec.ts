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

/**
 * The role relations on the Gellish 2020 library — content check (#16)
 *
 * 2020 states a relation's required roles with 5944 "has by definition as
 * first role a" and 5945 "has by definition as second role a", and who can
 * play a role with 5343 "by definition being a role of an individual thing"
 * and its subtypes (5817, 5847, 5849), stored role first with a 1986 phrase
 * ("is by definition a role of a"). 2012's 4731/4733/4714 mean other things
 * there and are not read.
 *
 * Checks, on the library as released:
 *   - 2850's own roles, 5954/5955, are playable by anything (730000);
 *   - chairman's walk answers grants, read player first;
 *   - 1225 resolves its two roles on itself;
 *   - a fact whose relation has no required role is refused, never a crash;
 *   - of the roles 5944/5945 name, only four have no grant on their chain,
 *     as released: 990157 "social entity" (a kind the release names as a
 *     role), the two management boards (below organisation) and "verified"
 *     (an assessment status). The release leaves owner and business partner
 *     (a kind of owner) without one too; Relica's seed grants owner to
 *     social entity, and business partner inherits it (#21).
 *     docs/dev/role-relations.check.sql finds the same four in SQL.
 *
 * Content check (#1056): reads the snapshot, writes nothing. A failure is a
 * finding about the library or Relica's seeds.
 */
describe("Role relations on Gellish 2020 — content check (#16)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let gellishBaseService: GellishBaseService;
  let validationService: ValidationService;

  const ANYTHING = "730000";
  const CHAIRMAN = "640100";
  const CLASSIFICATION = "1225";
  /** Roles with no grant on their chain, as released (#16), but owner and business partner (#21). */
  const KNOWN_UNGRANTED = [
    "6458", // management board
    "6470", // group management board
    "790378", // verified
    "990157", // social entity: a kind 6316/6317 name as a role
  ];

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
    // The validator asks only for entity types; it writes nothing.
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
      // read player first: the role (the granting level) on the right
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
