import { Pool } from "pg";
import Redis from "ioredis";
import { ConfigService } from "@nestjs/config";
import { MethodRegistry } from "../src/method-runtime/method-registry";
import { MethodRuntimeService } from "../src/method-runtime/method-runtime.service";
import { MethodInterpreterService } from "../src/method-runtime/dsl/method-interpreter.service";
import { QueryService } from "../src/query/query.service";
import { GellishToSQLConverter } from "../src/query/GellishToSQLConverter";
import { QueryResultProcessor } from "../src/query/query-result-processor.service";
import { GraphServicePg } from "../src/graph/graph.service.pg";
import { FactService } from "../src/fact/fact.service";
import { CacheService } from "../src/cache/cache.service";
import { GellishBaseService } from "../src/gellish-base/gellish-base.service";
import { LinearizationService } from "../src/linearization/linearization.service";
import { UIDService } from "../src/uid/uid.service";
import { ConceptService } from "../src/concept/concept.service";
import { TypeDetectorService } from "../src/method-runtime/resolution/type-detector";
import { ResolvedResult } from "../src/method-runtime/resolution/resolution.types";
import { e2ePool, e2eRedis, mintKind } from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";

/**
 * Envelope role kind-authoring — content check (#850)
 *
 * Exercises the three 4714 ("conceptual playing of a role by an individual
 * thing") kind-authoring methods:
 *
 *   canPlayRole(roleKindUid)        — write `K > 4714 > Y` (player-kind-first),
 *                                     guard duplicates, validate Y ⊂ 160170
 *   removeRolePlayability(factUid)  — deprecate the 4714 fact
 *   getPlayableRoles()              — read `K > 4714 > *`
 *
 * All three are kind-targeted STATIC methods: wired to 730000 (anything) via
 * 1727 (the kind itself has the method) and invoked ON kind entities. Dispatch
 * for kinds walks the kind's own lineage (resolveDispatchChain, nature=KIND)
 * and MethodRegistry.lookup matches 2069 and 1727 wiring identically — this
 * spec is the end-to-end proof that the 1727 path dispatches.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot
 * (`yarn workspace @relica/archivist content:check`). It installs nothing,
 * and fails if a method is missing. A failure is a finding about dev content.
 */
describe("Envelope role playability methods — content check (#850)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  const ANYTHING_UID = 730000; // mount point (matches getSubtypes/getSupertypes)
  const PHYSICAL_OBJECT_UID = 730044;
  const ROLE_ROOT_UID = 160170;
  const CAN_PLAY = 4714; // conceptual playing of a role by an individual thing

  // Static (1727) methods on 730000 (anything), invoked ON kind entities.
  const REQUIRED_METHODS = [
    { kindUid: ANYTHING_UID, name: "canPlayRole" },
    { kindUid: ANYTHING_UID, name: "removeRolePlayability" },
    { kindUid: ANYTHING_UID, name: "getPlayableRoles" },
  ];

  let collectionUid: number;

  // Fixture kinds
  let playerKindUid: number; // fresh person-like PO kind — the invocation target
  let roleParentUid: number; // fresh role kind directly under 160170
  let testRoleUid: number; // fresh role kind under roleParent (exercises cone expansion)

  // Cross-test state
  let playabilityFactUid: number;

  const suffix = `rp_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  // ---------------------------------------------------------------
  // Fixture helpers (through FactService, which maintains the caches)
  // ---------------------------------------------------------------

  const createKind = async (
    supertypeUid: number,
    supertypeName: string,
    name: string,
  ): Promise<number> => {
    const { uid } = await mintKind(factService, {
      name,
      parentUid: supertypeUid,
      parentName: supertypeName,
      collectionUid,
    });
    return uid;
  };

  beforeAll(async () => {
    pgPool = e2ePool();

    redis = e2eRedis({ lazyConnect: true });

    await pgPool.query("SELECT 1");
    await redis.connect();
    await redis.ping();

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      throw new Error("Content check: no collection found in the dev snapshot");
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    const configService = new ConfigService();
    graphService = new GraphServicePg(configService);
    await graphService.execQuery("SELECT 1");

    const linearizationService = new LinearizationService(
      graphService,
      null as any,
    );
    cacheService = new CacheService(redis, linearizationService);
    const gellishBaseService = new GellishBaseService(
      graphService,
      cacheService,
    );
    (linearizationService as any).gellishBaseService = gellishBaseService;

    uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      { deleteEntity: jest.fn() } as any,
      uidService,
      null as any, // validationService: the real one, below
      { executeQuery: jest.fn() } as any,
    );
    withRealValidation(factService);

    const conceptService = new ConceptService(
      graphService,
      cacheService,
      gellishBaseService,
    );
    const typeDetector = new TypeDetectorService(graphService, cacheService);
    const converter = new GellishToSQLConverter({} as any);
    const processor = new QueryResultProcessor();
    const queryService = new QueryService(
      graphService,
      gellishBaseService,
      converter,
      processor,
    );
    const interpreter = new MethodInterpreterService(queryService);
    registry = new MethodRegistry(graphService);

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    const passthroughResolution = {
      resolve: async (raw: any): Promise<ResolvedResult> => ({
        type: "passthrough",
        raw,
      }),
    };

    runtime = new MethodRuntimeService(
      registry,
      interpreter,
      factService,
      gellishBaseService,
      cacheService,
      conceptService as any,
      graphService,
      passthroughResolution as any,
      typeDetector,
    );

    // ----------------------------------------------------------
    // Fixture: fresh player kind (PO) + fresh role kinds.
    // testRole sits one level BELOW the role root so canPlayRole's
    // `$role > 1146 > 160170` validation exercises the GEL
    // descendant-cone expansion, not just an exact rh match.
    // ----------------------------------------------------------
    playerKindUid = await createKind(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("PersonLike"),
    );
    roleParentUid = await createKind(
      ROLE_ROOT_UID,
      "role",
      uniqueName("domainRole"),
    );
    testRoleUid = await createKind(
      roleParentUid,
      uniqueName("domainRole"),
      uniqueName("greeter"),
    );
  }, 30000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (graphService) {
      try {
        await (graphService as any)?.pgPool?.end?.();
      } catch {
        /* ignore */
      }
    }
    if (redis) {
      try {
        redis.disconnect();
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
  }, 15000);

  const invoke = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const resolved: any = await runtime.invoke(
      entityUid,
      methodName,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  // =====================================================================
  // Wiring & dispatch
  // =====================================================================

  it("wires all three methods to 730000 via 1727 (static)", async () => {
    const rows = await pgPool.query(
      `SELECT f_wiring.rel_type_uid, f_wiring.lh_object_uid, f_wiring.rh_object_name
       FROM facts f_wiring
       JOIN facts f_def ON f_def.lh_object_uid = f_wiring.rh_object_uid
       WHERE f_wiring.rel_type_uid IN (1727, 2069)
         AND f_def.rel_type_uid = 1225
         AND f_def.rh_object_name = 'Relica method definition'
         AND f_def.lh_object_name = ANY($1::text[])`,
      [["canPlayRole", "removeRolePlayability", "getPlayableRoles"]],
    );

    expect(rows.rows).toHaveLength(3);
    const names = rows.rows.map((r) => r.rh_object_name).sort();
    expect(names).toEqual([
      "canPlayRole",
      "getPlayableRoles",
      "removeRolePlayability",
    ]);
    for (const row of rows.rows) {
      expect(Number(row.rel_type_uid)).toBe(1727);
      expect(Number(row.lh_object_uid)).toBe(ANYTHING_UID);
    }
  });

  it("dispatch resolves canPlayRole for a kind entity from 730000 (1727 path)", async () => {
    const resolution = await runtime.resolve(playerKindUid, "canPlayRole", [
      collectionUid,
    ]);

    expect(resolution.resolvedFrom).toBe(ANYTHING_UID);
    expect(resolution.chain).toContain(ANYTHING_UID);
    // The kind entity's own lineage is the dispatch chain (nature=KIND path)
    expect(resolution.chain).toContain(playerKindUid);
    expect(resolution.params.map((p) => p.name)).toEqual(["roleKindUid"]);
  });

  // =====================================================================
  // canPlayRole
  // =====================================================================

  it("canPlayRole writes K > 4714 > Y (player-kind-first) when invoked ON the kind", async () => {
    const result = await invoke(playerKindUid, "canPlayRole", {
      roleKindUid: testRoleUid,
    });

    expect(result.guardSkipped).not.toBe(true);
    expect(result.createdFacts).toBeDefined();
    expect(result.createdFacts).toHaveLength(1);
    expect(result.returnMap?.role).toBe(testRoleUid);

    playabilityFactUid = result.createdFacts[0];

    const rows = await pgPool.query(`SELECT * FROM facts WHERE fact_uid = $1`, [
      playabilityFactUid,
    ]);
    expect(rows.rows).toHaveLength(1);
    const fact = rows.rows[0];
    expect(Number(fact.lh_object_uid)).toBe(playerKindUid);
    expect(Number(fact.rel_type_uid)).toBe(CAN_PLAY);
    expect(Number(fact.rh_object_uid)).toBe(testRoleUid);
  });

  it("canPlayRole is a no-op on duplicate invocation (not_exists guard)", async () => {
    const result = await invoke(playerKindUid, "canPlayRole", {
      roleKindUid: testRoleUid,
    });

    expect(result.guardSkipped).not.toBe(true);
    expect(result.createdFacts ?? []).toHaveLength(0);

    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3`,
      [playerKindUid, CAN_PLAY, testRoleUid],
    );
    expect(rows.rows).toHaveLength(1);
  });

  it("canPlayRole guard-skips when roleKindUid is not a role kind (⊄ 160170)", async () => {
    // playerKindUid is a physical-object kind — not under the role root.
    const result = await invoke(playerKindUid, "canPlayRole", {
      roleKindUid: playerKindUid,
    });

    expect(result.guardSkipped).toBe(true);
    expect(result.createdFacts ?? []).toHaveLength(0);

    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $1`,
      [playerKindUid, CAN_PLAY],
    );
    expect(rows.rows).toHaveLength(0);
  });

  // =====================================================================
  // getPlayableRoles
  // =====================================================================

  it("getPlayableRoles returns the playable role under the stable `roles` key", async () => {
    const result = await invoke(playerKindUid, "getPlayableRoles");

    expect(result.returnMap).toBeDefined();
    expect(Array.isArray(result.returnMap.roles)).toBe(true);
    expect(result.returnMap.roles.map(Number)).toContain(testRoleUid);
  });

  // =====================================================================
  // removeRolePlayability
  // =====================================================================

  it("removeRolePlayability deprecates the 4714 fact", async () => {
    expect(playabilityFactUid).toBeDefined();

    const result = await invoke(playerKindUid, "removeRolePlayability", {
      factUid: playabilityFactUid,
    });

    expect(result.deletedFacts).toBeDefined();
    expect(result.deletedFacts.map(Number)).toContain(playabilityFactUid);

    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts WHERE fact_uid = $1`,
      [playabilityFactUid],
    );
    expect(rows.rows).toHaveLength(0);
  });

  it("getPlayableRoles returns empty after removal", async () => {
    const result = await invoke(playerKindUid, "getPlayableRoles");

    expect(result.returnMap?.roles ?? []).toHaveLength(0);
  });
});
