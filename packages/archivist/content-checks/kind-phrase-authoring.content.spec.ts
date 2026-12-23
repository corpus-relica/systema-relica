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
  mintKind,
  nonLibraryCollectionsSql,
} from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";
import { Uid } from "@relica/types";

/**
 * Kind phrase-authoring — content check (#872, 5th T2 child of #852)
 *
 * Two write methods, both invoked ON KIND entities → wired 1727 (static),
 * dispatched via the 1146 chain:
 *
 *   addInversePhrase(phrase)  on relation 2850 — writes a 1986 inverse-phrase
 *     fact. Inverse phrases are relation-exclusive (DB: 873/874 of 1986 facts
 *     are under 2850).
 *   addSynonym(phrase)        on anything 730000 — writes a 1981 synonym fact.
 *     Synonyms are universal (DB: 58% of 1981 facts are NON-relations —
 *     aspects, physical objects, occurrences), so mounted on the root so it
 *     dispatches on every kind. Mirrors #870's universal `owns` mount.
 *   addAlias(phrase, relationUid 6066) on anything 730000 — a relation's
 *     forward phrase, a 6066 base phrase on Gellish 2020 (#17), for a kind
 *     of relation only.
 *
 * Both facts are SELF-REFERENTIAL: `lh_object_uid = rh_object_uid = kind`,
 * with the NEW phrase in `lh_object_name` and the forward/canonical phrase in
 * `rh_object_name` (per queries.pg.ts:349/357 + gellish-base:616-618). The DSL
 * expresses this via the #872 `[lhName=$phrase]` bracket-metadata primitive,
 * which overrides `lh_object_name` from the `$phrase` param while `$self`'s
 * resolved name supplies the forward phrase in rh. Both are duplicate-guarded
 * (#892) with the query-side [lhName=$phrase] filter: the same phrase is a
 * no-op, a different phrase is written.
 *
 * Fixture:
 *   relR  ⊂ 2850    (relation kind)
 *   poP   ⊂ 730044  (physical object kind — a NON-relation, exercises the
 *                    730000 mount and the addInversePhrase negative case)
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot
 * (`yarn workspace @relica/archivist content:check`). It installs nothing,
 * and fails if a method is missing. A failure is a finding about dev content.
 */
describe("Kind phrase-authoring — content check (#872)", () => {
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
  const RELATION_ROOT_UID = "2850";
  const ANYTHING_UID = "730000";
  const INVERSE_PHRASE_REL = "1986";
  const SYNONYM_REL = "1981";
  const BASE_PHRASE_REL = "6066";

  const REQUIRED_METHODS = [
    { kindUid: RELATION_ROOT_UID, name: "addInversePhrase" },
    { kindUid: ANYTHING_UID, name: "addSynonym" },
    { kindUid: ANYTHING_UID, name: "addAlias" },
  ];

  let collectionUid: Uid;

  // Fixture
  let relR: Uid;
  let relRName: string;
  let poP: Uid;
  let poPName: string;

  const suffix = `kpa_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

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

    // Write methods, but only lateral (1981/1986) facts on the target kind —
    // stub validation (as #854/#869/#870/#871) rather than wiring the
    // FactService↔Validation cycle.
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

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the database checked`,
        );
      }
    }

    // Passthrough resolution — invoke() returns the raw MethodResult
    // (createdFacts + empty returnMap), which we assert against the DB.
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

    // ----- Fixture graph -----
    relRName = uniqueName("relR");
    relR = await createKind(RELATION_ROOT_UID, "relation", relRName);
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

  const fetchFact = async (factUid: Uid) => {
    const rows = await pgPool.query(
      `SELECT lh_object_uid, lh_object_name, rel_type_uid, rel_type_name,
              rh_object_uid, rh_object_name
       FROM facts WHERE fact_uid = $1`,
      [factUid],
    );
    return rows.rows[0];
  };

  // ---- addInversePhrase (relation kind, 2850) ----

  it("addInversePhrase writes a self-referential 1986 fact with the phrase in lh_object_name", async () => {
    const phrase = uniqueName("is an inverse-test of");
    const result = await invoke(relR, "addInversePhrase", { phrase });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(result.createdFacts[0]);
    expect(fact.rel_type_uid).toBe(INVERSE_PHRASE_REL);
    expect(fact.lh_object_uid).toBe(relR);
    expect(fact.rh_object_uid).toBe(relR); // self-referential
    expect(fact.lh_object_name).toBe(phrase); // the NEW inverse phrase
    expect(fact.rh_object_name).toBe(relRName); // forward/canonical phrase
  }, 20000);

  // ---- addAlias with a forward phrase (6066, Gellish 2020, #17) ----

  it("addAlias gives a relation kind a forward phrase: a self-referential 6066 fact, named the library's way", async () => {
    const phrase = uniqueName("is a forward-test of");
    const result = await invoke(relR, "addAlias", {
      phrase,
      relationUid: BASE_PHRASE_REL,
    });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(result.createdFacts[0]);
    expect(fact).toMatchObject({
      rel_type_uid: BASE_PHRASE_REL,
      rel_type_name: "is a base phrase for",
      lh_object_uid: relR,
      lh_object_name: phrase,
      rh_object_uid: relR,
      rh_object_name: relRName,
    });
  }, 20000);

  it("addAlias refuses a forward phrase for a kind that isn't a relation", async () => {
    await expect(
      invoke(poP, "addAlias", {
        phrase: uniqueName("is a po-phrase of"),
        relationUid: BASE_PHRASE_REL,
      }),
    ).rejects.toThrow(/A forward phrase is a name for a kind of relation/);
  }, 20000);

  // ---- addSynonym on a relation kind (dispatched from 730000) ----

  it("addSynonym writes a self-referential 1981 fact on a relation kind", async () => {
    const phrase = uniqueName("rel-synonym-test");
    const result = await invoke(relR, "addSynonym", { phrase });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(result.createdFacts[0]);
    expect(fact.rel_type_uid).toBe(SYNONYM_REL);
    expect(fact.lh_object_uid).toBe(relR);
    expect(fact.rh_object_uid).toBe(relR);
    expect(fact.lh_object_name).toBe(phrase);
    expect(fact.rh_object_name).toBe(relRName);
  }, 20000);

  // ---- addSynonym on a NON-relation kind (proves the 730000 mount) ----

  it("addSynonym dispatches on a non-relation kind (physical object) via the 730000 mount", async () => {
    const phrase = uniqueName("po-synonym-test");
    const result = await invoke(poP, "addSynonym", { phrase });

    expect(result.createdFacts).toHaveLength(1);
    const fact = await fetchFact(result.createdFacts[0]);
    expect(fact.rel_type_uid).toBe(SYNONYM_REL);
    expect(fact.lh_object_uid).toBe(poP);
    expect(fact.rh_object_uid).toBe(poP);
    expect(fact.lh_object_name).toBe(phrase);
    expect(fact.rh_object_name).toBe(poPName);
  }, 20000);

  // ---- negative: addInversePhrase is relation-only (not on 730000) ----

  it("addInversePhrase does NOT dispatch on a non-relation kind (relation-only mount)", async () => {
    await expect(
      invoke(poP, "addInversePhrase", { phrase: uniqueName("nope") }),
    ).rejects.toThrow(/No method "addInversePhrase"/);
  }, 20000);

  // ---- duplicate-safety (#892): [lhName=$phrase] query filter guard ----

  it("addInversePhrase is duplicate-safe: same phrase no-ops, different phrase still writes", async () => {
    const phrase = uniqueName("dup-inverse of");
    const first = await invoke(relR, "addInversePhrase", { phrase });
    expect(first.createdFacts).toHaveLength(1);

    // Same phrase again → guard matches by lh_object_name → no duplicate
    const again = await invoke(relR, "addInversePhrase", { phrase });
    expect(again.createdFacts ?? []).toHaveLength(0);
    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts
       WHERE lh_object_uid = $1 AND rh_object_uid = $1
         AND rel_type_uid = $2 AND lh_object_name = $3`,
      [relR, INVERSE_PHRASE_REL, phrase],
    );
    expect(rows.rows).toHaveLength(1);

    // A DIFFERENT phrase is NOT blocked (the guard filters on the phrase,
    // not on mere existence of any 1986 fact)
    const other = await invoke(relR, "addInversePhrase", {
      phrase: uniqueName("other-inverse of"),
    });
    expect(other.createdFacts).toHaveLength(1);
  }, 20000);

  it("addSynonym is duplicate-safe: same phrase no-ops, different phrase still writes", async () => {
    const phrase = uniqueName("dup-synonym");
    const first = await invoke(poP, "addSynonym", { phrase });
    expect(first.createdFacts).toHaveLength(1);

    const again = await invoke(poP, "addSynonym", { phrase });
    expect(again.createdFacts ?? []).toHaveLength(0);
    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts
       WHERE lh_object_uid = $1 AND rh_object_uid = $1
         AND rel_type_uid = $2 AND lh_object_name = $3`,
      [poP, SYNONYM_REL, phrase],
    );
    expect(rows.rows).toHaveLength(1);

    const other = await invoke(poP, "addSynonym", {
      phrase: uniqueName("other-synonym"),
    });
    expect(other.createdFacts).toHaveLength(1);
  }, 20000);

  // ---- read-back through the canonical readers ----

  it("the written phrases are surfaced by getInverses / getSynonyms", async () => {
    const inversePhrase = uniqueName("readback-inverse");
    const synonymPhrase = uniqueName("readback-synonym");
    await invoke(relR, "addInversePhrase", { phrase: inversePhrase });
    await invoke(relR, "addSynonym", { phrase: synonymPhrase });

    const gbs = new GellishBaseService(graphService, cacheService);
    const inverses = await gbs.getInverses(relR, [collectionUid]);
    const synonyms = await (gbs as any)._getSynonymsImpl(relR, null);
    expect(inverses.some((f: any) => f.lh_object_name === inversePhrase)).toBe(
      true,
    );
    expect(synonyms.some((f: any) => f.lh_object_name === synonymPhrase)).toBe(
      true,
    );
  }, 20000);
});
