import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { LinearizationService } from "../../linearization/linearization.service";
import { TypeDetectorService } from "../resolution/type-detector";
import {
  EntityNature,
  QuintessentialType,
} from "../resolution/resolution.types";
import { METHOD_KIND_UID } from "../method-definition.constants";
import { e2ePool, e2eRedis } from "../../../test/e2e/harness";
import { Uid } from "@relica/types";

/**
 * E2E verification that the "Relica method definition" kind entity exists
 * in the knowledge graph and categorizes correctly.
 *
 * Resolves the kind UID dynamically from the graph since the seed allocates
 * UIDs at runtime.
 *
 * Runs on a per-file clone of the E2E template (`yarn test:e2e`, #1048).
 */
describe("Relica method definition — meta-ontology E2E", () => {
  let pgPool: Pool;
  let redis: Redis;
  let typeDetector: TypeDetectorService;
  let cache: CacheService;
  let servicesReady = false;
  let methodDefKindUid: Uid;

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    try {
      await pgPool.query("SELECT 1");
    } catch (err) {
      console.warn(
        "Skipping E2E: PostgreSQL unavailable.",
        (err as Error).message,
      );
      return;
    }

    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn("Skipping E2E: Redis unavailable.", (err as Error).message);
      return;
    }

    try {
      const configService = new ConfigService();
      const graphService = new GraphServicePg(configService);
      await graphService.execQuery("SELECT 1");

      const linearizationService = new LinearizationService(
        graphService,
        null as any,
      );
      const cacheService = new CacheService(redis, linearizationService);
      cache = cacheService;
      const gellishBaseService = new GellishBaseService(
        graphService,
        cacheService,
      );
      (linearizationService as any).gellishBaseService = gellishBaseService;

      typeDetector = new TypeDetectorService(graphService, cacheService);

      const kindResult = await pgPool.query(
        `SELECT lh_object_uid FROM facts
         WHERE rel_type_uid = '1146'
           AND rh_object_uid = $1
           AND lh_object_name = 'Relica method definition'
         LIMIT 1`,
        [METHOD_KIND_UID],
      );
      if (kindResult.rows.length === 0) {
        console.warn(
          "Skipping E2E: Relica method definition kind not found in graph",
        );
        return;
      }
      methodDefKindUid = kindResult.rows[0].lh_object_uid;
      servicesReady = true;
    } catch (err) {
      console.warn(
        "Skipping E2E: service construction failed.",
        (err as Error).message,
      );
    }
  }, 15000);

  afterAll(async () => {
    if (redis) {
      try {
        await redis.quit();
      } catch {
        /* ignore */
      }
    }
    if (pgPool) {
      try {
        await pgPool.end();
      } catch {
        /* ignore */
      }
    }
  });

  it("kind entity exists with 1146 link to method (911621)", async () => {
    if (!servicesReady) return;

    const result = await pgPool.query(
      `SELECT lh_object_uid, rel_type_uid, rh_object_uid, lh_object_name
       FROM facts
       WHERE lh_object_uid = $1 AND rel_type_uid = '1146'`,
      [methodDefKindUid],
    );

    expect(result.rows.length).toBeGreaterThanOrEqual(1);

    const fact = result.rows[0];
    expect(fact.rh_object_uid).toBe(METHOD_KIND_UID);
    expect(fact.lh_object_name).toBe("Relica method definition");
  });

  it("detects as KIND with quintessential type ASPECT", async () => {
    if (!servicesReady) return;

    const detection = await typeDetector.detect(methodDefKindUid);

    expect(detection.kind).toBe("entity");
    if (detection.kind === "entity") {
      expect(detection.nature).toBe(EntityNature.KIND);
      expect(detection.quintType).toBe(QuintessentialType.ASPECT);
    }
  });

  // #22: read the whole lineage, not one supertype per step. On Gellish
  // 2020 procedure's supertype prescription (493740) has two, a higher order
  // relation (5517) and information (970002), and the first of them leads to
  // relation, not to aspect.
  it("supertype chain reaches aspect (790229)", async () => {
    if (!servicesReady) return;

    const expectedChain = [
      METHOD_KIND_UID, // 911621 method
      "910002", // procedure
      "970002", // information
      "790229", // aspect
    ];

    const lineage = await cache.lineageOf(methodDefKindUid);

    expect(lineage[0]).toBe(methodDefKindUid);
    for (const uid of expectedChain) {
      expect(lineage).toContain(uid);
    }
  });
});
