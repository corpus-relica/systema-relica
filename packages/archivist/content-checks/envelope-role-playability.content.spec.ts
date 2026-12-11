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
import { EntityService } from "../src/entity/entity.service";
import { TypeDetectorService } from "../src/method-runtime/resolution/type-detector";
import { ResolvedResult } from "../src/method-runtime/resolution/resolution.types";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintKind,
  nonLibraryCollectionsSql,
} from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";
import { Uid } from "@relica/types";

/**
 * Envelope role kind-authoring — content check (#850)
 *
 * Exercises the three role-grant kind-authoring methods, on Gellish 2020's
 * 5343 "by definition being a role of an individual thing" and its subtypes
 * (#16):
 *
 *   canPlayRole(roleKindUid)        — write `K > 5343 > Y` (player-kind-first),
 *                                     guard duplicates in both stored orders,
 *                                     validate Y ⊂ 160170
 *   removeRolePlayability(factUid)  — deprecate the grant fact
 *   getPlayableRoles()              — read `K > 5343 > *` (Relica's player
 *                                     first) and `* > 5343 > K` (the
 *                                     library's role first)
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

  const ANYTHING_UID = "730000"; // mount point (matches getSubtypes/getSupertypes)
  const PHYSICAL_OBJECT_UID = "730044";
  const ROLE_ROOT_UID = "160170";
  const CAN_PLAY = "5343"; // by definition being a role of an individual thing (2020)

  // Static (1727) methods on 730000 (anything), invoked ON kind entities.
  const REQUIRED_METHODS = [
    { kindUid: ANYTHING_UID, name: "canPlayRole" },
    { kindUid: ANYTHING_UID, name: "removeRolePlayability" },
    { kindUid: ANYTHING_UID, name: "getPlayableRoles" },
  ];

  let collectionUid: Uid;

  // Fixture kinds
  let playerKindUid: Uid; // fresh person-like PO kind — the invocation target
  let roleParentUid: Uid; // fresh role kind directly under 160170
  let testRoleUid: Uid; // fresh role kind under roleParent (exercises cone expansion)

  // Cross-test state
  let playabilityFactUid: Uid;

  const suffix = `rp_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  // ---------------------------------------------------------------
  // Fixture helpers (through FactService, which maintains the caches)
  // ---------------------------------------------------------------

  const createKind = async (
    supertypeUid: Uid,
    supertypeName: string,
    name: string,
  ): Promise<Uid> => {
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

    const collRows = await pgPool.query(nonLibraryCollectionsSql(1));
    if (collRows.rows.length === 0) {
      throw new Error(
        "Content check: no collection found in the database checked",
      );
    }
    collectionUid = collRows.rows[0].collection_uid;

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

    const entityService = new EntityService(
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
          `Content check: method '${name}' is not defined on ${kindUid} in the database checked`,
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
      entityService as any,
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
    entityUid: Uid,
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
       WHERE f_wiring.rel_type_uid IN ('1727', '2069')
         AND f_def.rel_type_uid = '1225'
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
      expect(row.rel_type_uid).toBe("1727");
      expect(row.lh_object_uid).toBe(ANYTHING_UID);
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

  it("canPlayRole writes K > 5343 > Y (player-kind-first) when invoked ON the kind", async () => {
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
    expect(fact.lh_object_uid).toBe(playerKindUid);
    expect(fact.rel_type_uid).toBe(CAN_PLAY);
    expect(fact.rh_object_uid).toBe(testRoleUid);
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
    expect(result.returnMap.roles).toContain(testRoleUid);
  });

  // =====================================================================
  // removeRolePlayability
  // =====================================================================

  it("removeRolePlayability deprecates the 5343 fact", async () => {
    expect(playabilityFactUid).toBeDefined();

    const result = await invoke(playerKindUid, "removeRolePlayability", {
      factUid: playabilityFactUid,
    });

    expect(result.deletedFacts).toBeDefined();
    expect(result.deletedFacts).toContain(playabilityFactUid);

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

  // =====================================================================
  // A grant stored the library's way: role first (#16)
  // =====================================================================

  it("reads a grant stored role first, and canPlayRole then writes nothing", async () => {
    const libraryRoleUid = await createKind(
      roleParentUid,
      uniqueName("domainRole"),
      uniqueName("libraryGranted"),
    );
    await insertFacts(factService, [
      {
        lh_object_uid: libraryRoleUid,
        lh_object_name: uniqueName("libraryGranted"),
        rel_type_uid: CAN_PLAY,
        rel_type_name: "is by definition a role of a",
        rh_object_uid: playerKindUid,
        rh_object_name: uniqueName("PersonLike"),
        collection_uid: collectionUid,
      },
    ]);

    const roles = await invoke(playerKindUid, "getPlayableRoles");
    expect(roles.returnMap?.roles ?? []).toEqual([libraryRoleUid]);

    // The library's grant already says it: a player-first copy would be a
    // duplicate (#810), so the method skips instead of failing.
    const result = await invoke(playerKindUid, "canPlayRole", {
      roleKindUid: libraryRoleUid,
    });
    expect(result.guardSkipped).toBe(true);
    expect(result.createdFacts ?? []).toHaveLength(0);
  });
});
