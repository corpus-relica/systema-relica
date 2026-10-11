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
 * addQualification — content check (#873, 6th T2 child of #852)
 *
 * `addQualification(name)` authors a qualitative value into an aspect kind's
 * vocabulary via rel 1726 ("is a qualification of"). Kind-wired 1727 (static)
 * on the ASPECT ROOT 790229 — dispatched via the aspect kind's own 1146 chain.
 *
 * Unlike #872's phrase methods (self-referential facts), this MINTS a NEW
 * qualification entity Q and writes `Q > 1726 > aspectKind` (role-1 4328
 * qualifier / role-2 4329 nature). Idempotent: `findOrNew($name, 1726, $self)`
 * interns Q (reuse existing same-named qualifier under $self, else mint), and a
 * `query:` + `if: not_exists` dup-guard skips the write on reuse
 * (submitBinaryFacts has no ON CONFLICT).
 *
 *   DSL:
 *     let $self = $entityUid.$entityName
 *     let $q = findOrNew($name, 1726, $self)
 *     let $existing = query: $q > 1726 > $self
 *     if: $existing not_exists
 *       let $f = $q > 1726 > $self
 *     return:
 *       qualification: $q
 *
 * Mount is aspect-EXCLUSIVE (not universal like #872 addSynonym): the 48% of
 * live 1726 usage that is non-aspect is bulk-imported reference data (units of
 * measure grouped under a "scale" entity; enumerated occurrence sub-kinds), not
 * interactive vocabulary authoring. Test 4 proves a non-aspect kind can't
 * dispatch it.
 *
 * Fixture:
 *   aspectA ⊂ 790229  (aspect kind — the vocabulary owner)
 *   poP     ⊂ 730044  (physical object kind — non-aspect, negative case)
 *
 * Content check (#1056): checks this method as stored on dev, on a
 * throwaway clone of the dev snapshot
 * (`yarn workspace @relica/archivist content:check`). It installs nothing,
 * and fails if a method is missing. A failure is a finding about dev content.
 */
describe("addQualification — content check (#873)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let typeDetector: TypeDetectorService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  const ASPECT_ROOT_UID = 790229;
  const PHYSICAL_OBJECT_UID = 730044;
  const QUALIFICATION_REL = 1726;

  const REQUIRED_METHODS = [
    { kindUid: ASPECT_ROOT_UID, name: "addQualification" },
  ];

  let collectionUid: number;

  // Fixture
  let aspectA: number;
  let aspectAName: string;
  let poP: number;
  let poPName: string;

  const suffix = `addqual_e2e_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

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

    // Only lateral (1726) + minted-entity facts on throwaway fixtures — stub
    // validation (as #854/#869/#870/#871/#872) rather than wiring the
    // FactService↔Validation cycle.
    const conceptStub = { deleteEntity: jest.fn() } as any;
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      conceptStub,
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

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    // Passthrough resolution — invoke() returns the raw MethodResult
    // ({ createdFacts, returnMap }), which we assert against the DB.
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

    // ----- Fixture graph (FactService maintains the lineage caches) -----
    aspectAName = uniqueName("aspectA");
    aspectA = await createKind(ASPECT_ROOT_UID, "aspect", aspectAName);
    poPName = uniqueName("poP");
    poP = await createKind(PHYSICAL_OBJECT_UID, "physical object", poPName);
  }, 30000);

  // No data cleanup: the spec runs on its own clone, dropped after the file.
  afterAll(async () => {
    if (graphService) {
      try {
        await graphService.onModuleDestroy?.();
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
      collectionUid, // the caller owns it, so writes are allowed (#1102)
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  const fetchFact = async (factUid: number) => {
    const rows = await pgPool.query(
      `SELECT lh_object_uid, lh_object_name, rel_type_uid, rh_object_uid, rh_object_name
       FROM facts WHERE fact_uid = $1`,
      [factUid],
    );
    return rows.rows[0];
  };

  // ---- create a qualification (aspect kind, 790229) ----

  it("addQualification mints a Q and writes Q > 1726 > aspectKind (qualifier-first)", async () => {
    const name = uniqueName("teal");
    const result = await invoke(aspectA, "addQualification", { name });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(Number(result.createdFacts[0]));
    expect(Number(fact.rel_type_uid)).toBe(QUALIFICATION_REL);
    expect(fact.lh_object_name).toBe(name); // Q — the new qualifier
    expect(Number(fact.rh_object_uid)).toBe(aspectA); // the aspect kind (nature)
    expect(fact.rh_object_name).toBe(aspectAName);
    // Q's uid is the fact's lh; returnMap carries it as graph currency (bare uid)
    expect(Number(result.returnMap.qualification)).toBe(
      Number(fact.lh_object_uid),
    );
  }, 20000);

  // ---- idempotency: same name is a no-op, same Q returned ----

  it("addQualification is idempotent — repeat name writes 0 facts and returns the same Q", async () => {
    const name = uniqueName("crimson");
    const first = await invoke(aspectA, "addQualification", { name });
    expect(first.createdFacts).toHaveLength(1);
    const firstQ = Number(first.returnMap.qualification);

    const second = await invoke(aspectA, "addQualification", { name });
    // guard skipped → no new fact, but the reused Q is still returned
    expect(second.createdFacts ?? []).toHaveLength(0);
    expect(Number(second.returnMap.qualification)).toBe(firstQ);

    // exactly one 1726 fact for this name under aspectA
    const rows = await pgPool.query(
      `SELECT count(*)::int AS n FROM facts
       WHERE rel_type_uid = $1 AND rh_object_uid = $2 AND lh_object_name = $3`,
      [QUALIFICATION_REL, aspectA, name],
    );
    expect(rows.rows[0].n).toBe(1);
  }, 20000);

  // ---- an optional definition, stored as the library does (#1267) ----

  it("a definition is stored split: partial = the text, full = 'is a(n) <aspect kind> ' + it", async () => {
    const name = uniqueName("umber");
    const text = "that is a dark brown";
    const result = await invoke(aspectA, "addQualification", {
      name,
      definition: text,
    });
    expect(result.createdFacts).toHaveLength(1);
    const rows = await pgPool.query(
      `SELECT partial_definition, full_definition FROM facts WHERE fact_uid = $1`,
      [Number(result.createdFacts[0])],
    );
    const article = /^[aeiou]/i.test(aspectAName) ? "an" : "a";
    expect(rows.rows[0]).toEqual({
      partial_definition: text,
      full_definition: `is ${article} ${aspectAName} ${text}`,
    });
  }, 20000);

  // ---- a distinct name mints a distinct qualification ----

  it("a distinct name mints a distinct qualification entity + fact", async () => {
    const name = uniqueName("amber");
    const result = await invoke(aspectA, "addQualification", { name });
    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(Number(result.createdFacts[0]));
    expect(fact.lh_object_name).toBe(name);
    expect(Number(fact.rh_object_uid)).toBe(aspectA);
  }, 20000);

  // ---- negative: aspect-exclusive mount (not on a physical object) ----

  it("addQualification does NOT dispatch on a non-aspect kind (aspect-only mount)", async () => {
    await expect(
      invoke(poP, "addQualification", { name: uniqueName("nope") }),
    ).rejects.toThrow(/No method "addQualification"/);
  }, 20000);

  // ---- read-back: the aspect kind's vocabulary contains the added values ----

  it("the added values appear in the aspect kind's 1726 vocabulary", async () => {
    const v1 = uniqueName("readback-viridian");
    const v2 = uniqueName("readback-cerulean");
    const r1 = await invoke(aspectA, "addQualification", { name: v1 });
    const r2 = await invoke(aspectA, "addQualification", { name: v2 });

    const rows = await pgPool.query(
      `SELECT lh_object_name FROM facts
       WHERE rel_type_uid = $1 AND rh_object_uid = $2`,
      [QUALIFICATION_REL, aspectA],
    );
    const vocab = rows.rows.map((r: any) => r.lh_object_name);
    expect(vocab).toEqual(expect.arrayContaining([v1, v2]));
  }, 20000);
});
