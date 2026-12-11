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
 * Role-side readers — content check (#871, 4th T2 child of #852)
 *
 * Three envelope readers, all invoked ON KIND entities → wired 1727 (static,
 * "the kind itself has the method"; #854 precedent), dispatched via the 1146
 * chain:
 *
 *   getRequiredRoles   on relation 2850 — the FIRST NATIVE (TS-backed) method.
 *     Surfaces #841's upward closest-first walk (unexpressible in GEL) via
 *     NATIVE_READERS → GellishBaseService.getEffectiveRequiredRoleFacts, and
 *     returns the effective 5944/5945 FACTS as fact-UID graph currency →
 *     hydrated to ResolvedFacts by the SHARED resolution layer.
 *   getPossiblePlayers on role 160170 — DSL, both stored orders of a 5343
 *     grant (and its subtypes): Relica's `* > 5343 > $self` (player first)
 *     and the library's `$self > 5343 > *` (role first), joined under
 *     `players` (Gellish 2020, #16).
 *   getRequirers       on role 160170 — DSL, union `* > 5944 > $self` +
 *     `* > 5945 > $self` (two bindings, multi-ref return sugar).
 *
 * getRequiredRoles' behaviour (fact-UID currency, closest-first walk) is a
 * platform test (src/method-runtime/__tests__/native-method.e2e.spec.ts); here
 * only its wiring on dev is checked.
 *
 * Fixture:
 *   role1, role2, lonelyRole   ⊂ 160170
 *   relR (⊂ 2850) requires role1 (5944) + role2 (5945)
 *   kindPlayer (⊂ 730044) can play role1 + role2 (5343, player first)
 *   libraryRole ⊂ 160170, granted to kindPlayer the library's way:
 *     `libraryRole > 5343 "is by definition a role of a" > kindPlayer`
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("Role-side readers — content check (#871)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let typeDetector: TypeDetectorService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  const PHYSICAL_OBJECT_UID = "730044";
  const ROLE_ROOT_UID = "160170";
  const RELATION_ROOT_UID = "2850";
  const REQ_ROLE1 = "5944";
  const REQ_ROLE2 = "5945";
  const CAN_PLAY = "5343";

  // All three are static (1727): the kind itself has the method.
  const REQUIRED_METHODS = [
    { kindUid: RELATION_ROOT_UID, name: "getRequiredRoles" },
    { kindUid: ROLE_ROOT_UID, name: "getPossiblePlayers" },
    { kindUid: ROLE_ROOT_UID, name: "getRequirers" },
  ];

  let collectionUid: Uid;

  // Fixture
  let role1: Uid;
  let role2: Uid;
  let lonelyRole: Uid;
  let libraryRole: Uid;
  let kindPlayer: Uid;
  let relR: Uid;
  let relRName: string;

  const suffix = `rsr_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const createKind = async (
    supertypeUid: Uid,
    supertypeName: string,
    name: string,
  ): Promise<Uid> => {
    // FactService maintains the kind's lineage and its ancestors' subtypes.
    const { uid } = await mintKind(factService, {
      name,
      parentUid: supertypeUid,
      parentName: supertypeName,
      collectionUid,
    });
    return uid;
  };

  const insertFact = async (
    lhUid: Uid,
    lhName: string,
    relUid: Uid,
    relName: string,
    rhUid: Uid,
    rhName: string,
  ): Promise<Uid> => {
    const [row] = await insertFacts(factService, [
      {
        lh_object_uid: lhUid,
        lh_object_name: lhName,
        rel_type_uid: relUid,
        rel_type_name: relName,
        rh_object_uid: rhUid,
        rh_object_name: rhName,
        collection_uid: collectionUid,
      },
    ]);
    return row.fact_uid;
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

    // Readers only — no fact mutation beyond fixtures; stub validation (as
    // #854/#869/#870) rather than wiring the FactService↔Validation cycle.
    const entityStub = { deleteEntity: jest.fn() } as any;
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      entityStub,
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
    typeDetector = new TypeDetectorService(graphService, cacheService);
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

    const defKindUid = await registry.resolveMethodDefKindUid();
    if (!defKindUid) {
      throw new Error(
        "Content check: Relica method definition kind not found in the database checked",
      );
    }

    // Passthrough resolution for the runtime → invoke() returns the raw
    // MethodResult (returnMap of UIDs), which we assert directly.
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

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the database checked`,
        );
      }
    }

    // ----- Fixture graph -----
    role1 = await createKind(ROLE_ROOT_UID, "role", uniqueName("role1"));
    role2 = await createKind(ROLE_ROOT_UID, "role", uniqueName("role2"));
    lonelyRole = await createKind(
      ROLE_ROOT_UID,
      "role",
      uniqueName("lonelyRole"),
    );
    kindPlayer = await createKind(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("kindPlayer"),
    );
    relR = await createKind(RELATION_ROOT_UID, "relation", uniqueName("relR"));
    relRName = uniqueName("relR");

    // relR requires role1 (role-1) + role2 (role-2)
    await insertFact(
      relR,
      relRName,
      REQ_ROLE1,
      "has by definition as first role a",
      role1,
      uniqueName("role1"),
    );
    await insertFact(
      relR,
      relRName,
      REQ_ROLE2,
      "has by definition as second role a",
      role2,
      uniqueName("role2"),
    );
    // kindPlayer can play both roles
    await insertFact(
      kindPlayer,
      uniqueName("kindPlayer"),
      CAN_PLAY,
      "can by definition possibly play a role as a",
      role1,
      uniqueName("role1"),
    );
    await insertFact(
      kindPlayer,
      uniqueName("kindPlayer"),
      CAN_PLAY,
      "can by definition possibly play a role as a",
      role2,
      uniqueName("role2"),
    );

    // A grant stored the library's way: role first, read by its 1986 phrase.
    libraryRole = await createKind(
      ROLE_ROOT_UID,
      "role",
      uniqueName("libraryRole"),
    );
    await insertFact(
      libraryRole,
      uniqueName("libraryRole"),
      CAN_PLAY,
      "is by definition a role of a",
      kindPlayer,
      uniqueName("kindPlayer"),
    );

    // FactService maintained the fixture kinds' lineage caches.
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
      collectionUid, // the caller owns it, so writes are allowed (#1102)
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  // ---- getPossiblePlayers ----

  it("getPossiblePlayers returns the player kinds under the stable `players` key", async () => {
    const result = await invoke(role1, "getPossiblePlayers");
    const players = result.returnMap?.players ?? [];
    expect(players).toContain(kindPlayer);
  }, 20000);

  it("getPossiblePlayers reads a grant stored role first, as the library stores them (#16)", async () => {
    const result = await invoke(libraryRole, "getPossiblePlayers");
    expect(result.returnMap?.players ?? []).toEqual([kindPlayer]);
  }, 20000);

  it("getPossiblePlayers on a role with no players is empty", async () => {
    const result = await invoke(lonelyRole, "getPossiblePlayers");
    const players = result.returnMap?.players;
    expect(players === undefined || players.length === 0).toBe(true);
  }, 20000);

  // ---- getRequirers ----

  it("getRequirers splits requiring relation kinds by 5944 / 5945", async () => {
    // role1 is required as role-1 (5944) by relR → asRole1 = [relR], asRole2 empty
    const r1 = await invoke(role1, "getRequirers");
    expect(r1.returnMap?.asRole1 ?? []).toContain(relR);
    expect((r1.returnMap?.asRole2 ?? []).length).toBe(0);

    // role2 is required as role-2 (5945) by relR → asRole2 = [relR], asRole1 empty
    const r2 = await invoke(role2, "getRequirers");
    expect((r2.returnMap?.asRole1 ?? []).length).toBe(0);
    expect(r2.returnMap?.asRole2 ?? []).toContain(relR);
  }, 20000);

  it("getRequirers on a role required by nothing is empty", async () => {
    const result = await invoke(lonelyRole, "getRequirers");
    expect((result.returnMap?.asRole1 ?? []).length).toBe(0);
    expect((result.returnMap?.asRole2 ?? []).length).toBe(0);
  }, 20000);

  // ---- wiring ----

  it("wires all three methods via 1727 (static) on their mounts", async () => {
    const check = async (kindUid: Uid, name: string) => {
      const rows = await pgPool.query(
        `SELECT f_wiring.rel_type_uid FROM facts f_wiring
         JOIN facts f_def ON f_def.lh_object_uid = f_wiring.rh_object_uid
         WHERE f_wiring.lh_object_uid = $1
           AND f_wiring.rel_type_uid IN ('1727', '2069')
           AND f_def.rel_type_uid = '1225'
           AND f_def.lh_object_name = $2`,
        [kindUid, name],
      );
      expect(rows.rows.length).toBeGreaterThan(0);
      expect(rows.rows[0].rel_type_uid).toBe("1727");
    };

    await check(RELATION_ROOT_UID, "getRequiredRoles");
    await check(ROLE_ROOT_UID, "getPossiblePlayers");
    await check(ROLE_ROOT_UID, "getRequirers");
  }, 20000);
});
