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
import { EntityRetrievalService } from "../src/entity-retrieval/entity-retrieval.service";
import { ValidationService } from "../src/validation/validation.service";
import { TypeDetectorService } from "../src/method-runtime/resolution/type-detector";
import { ResolvedResult } from "../src/method-runtime/resolution/resolution.types";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
  nonLibraryCollectionsSql,
} from "../test/e2e/harness";
import { Uid } from "@relica/types";

/**
 * reclassify(fromKindUid, newKindUid) — content check (#868, #1262)
 *
 * reclassify swaps an individual's 1225 classification, but ONLY if the roles it
 * plays in its existing lateral relations remain valid under the new kind. The
 * gate is the DSL `assert: reclassificationValid($self, $newKind)` step →
 * FactService.validateReclassification (delta-checked role-playability re-run of
 * the individual's facts with a kindOverride).
 *
 * Fixture constructs a genuine role constraint:
 *   - relR requires role1 (5944) + role2 (5945)
 *   - kindA can play both roles (5343); kindA2 ⊂ kindA (inherits); kindB cannot
 *   - individual `ind` (kindA) participates: `ind > relR > other`
 * Then:
 *   - reclassify(ind → kindA2)  → SUCCEEDS (subtype still plays role1)
 *   - reclassify(ind → kindB)   → REJECTED (kindB can't play role1)
 *
 * Since #1262 it replaces ONE named classification (`fromKindUid`), writes
 * the new one first with the old one's description, and refuses with a reason
 * (a kind it isn't classified as, a new kind that isn't a kind reaching
 * anything); other classifications stay.
 *
 * This method is instance-wired (2069) to 730000 — any individual can be
 * reclassified.
 *
 * Content check (#1056): checks this method as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("reclassify(fromKindUid, newKindUid) — content check (#868, #1262)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  const ANYTHING_UID = "730000";
  const PHYSICAL_OBJECT_UID = "730044";
  const ROLE_ROOT_UID = "160170";
  const RELATION_ROOT_UID = "2850";
  const REQ_ROLE1 = "5944"; // Gellish 2020 (#16)
  const REQ_ROLE2 = "5945";
  const CAN_PLAY = "5343"; // player first, as Relica stores it
  const CLASSIFICATION = "1225";

  const REQUIRED_METHODS = [{ kindUid: ANYTHING_UID, name: "reclassify" }];

  let collectionUid: Uid;

  // Fixture kinds/roles/relation
  let kindA: Uid;
  let kindA2: Uid; // ⊂ kindA — compatible reclassify target
  let kindB: Uid; // ⊂ PO, sibling of A — incompatible target
  let role1: Uid;
  let role2: Uid;
  let relR: Uid;
  let relRName: string;
  let otherUid: Uid;

  const suffix = `rc_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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

  const createIndividual = async (
    kindUid: Uid,
    kindName: string,
    name: string,
  ): Promise<Uid> => {
    const { uid } = await mintIndividual(factService, {
      name,
      kindUid,
      kindName,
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

    // Wire a REAL ValidationService (reclassify's gate must actually fire).
    // Break the FactService ↔ ValidationService ↔ EntityRetrievalService cycle
    // by constructing FactService with a null validationService, then patching.
    const entityStub = { deleteEntity: jest.fn() } as any;
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      entityStub,
      uidService,
      null as any, // validationService — patched below
      { executeQuery: jest.fn() } as any,
    );
    const entityRetrieval = new EntityRetrievalService(
      cacheService,
      graphService,
      factService,
    );
    const validationService = new ValidationService(
      entityRetrieval,
      gellishBaseService,
    );
    (factService as any).validationService = validationService;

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

    const defKindUid = await registry.resolveMethodDefKindUid();
    if (!defKindUid) {
      throw new Error(
        "Content check: Relica method definition kind not found in the database checked",
      );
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

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the database checked`,
        );
      }
    }

    // ----- Fixture graph -----
    kindA = await createKind(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("KindA"),
    );
    kindA2 = await createKind(kindA, uniqueName("KindA"), uniqueName("KindA2"));
    kindB = await createKind(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("KindB"),
    );
    role1 = await createKind(ROLE_ROOT_UID, "role", uniqueName("role1"));
    role2 = await createKind(ROLE_ROOT_UID, "role", uniqueName("role2"));
    relR = await createKind(RELATION_ROOT_UID, "relation", uniqueName("relR"));
    relRName = uniqueName("relR");

    // relR requires role1 (role-1) and role2 (role-2)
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
    // kindA can play BOTH roles; kindB can play neither
    await insertFact(
      kindA,
      uniqueName("KindA"),
      CAN_PLAY,
      "can by definition possibly play a role as a",
      role1,
      uniqueName("role1"),
    );
    await insertFact(
      kindA,
      uniqueName("KindA"),
      CAN_PLAY,
      "can by definition possibly play a role as a",
      role2,
      uniqueName("role2"),
    );

    // other individual (kindA) fills role-2 of the participation fact
    otherUid = await createIndividual(
      kindA,
      uniqueName("KindA"),
      uniqueName("other"),
    );

    // FactService maintained the fixture kinds' lineage caches and put relR
    // in the 2850 descendant cone (getAllRelatedFacts needs it there to see
    // the `ind > relR > other` participation fact).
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

  // Fresh individual (kindA) with a participation fact `ind > relR > other`.
  const freshParticipant = async (label: string): Promise<Uid> => {
    const ind = await createIndividual(
      kindA,
      uniqueName("KindA"),
      uniqueName(label),
    );
    await insertFact(
      ind,
      uniqueName(label),
      relR,
      relRName,
      otherUid,
      uniqueName("other"),
    );
    return ind;
  };

  it("reclassify to a compatible subtype (kindA2) succeeds — swaps 1225", async () => {
    const ind = await freshParticipant("indOK");

    const result = await invoke(ind, "reclassify", {
      fromKindUid: kindA,
      newKindUid: kindA2,
    });

    expect(result.guardSkipped).not.toBe(true);
    expect(result.createdFacts).toHaveLength(1);
    expect(result.deletedFacts).toHaveLength(1);

    // old 1225 (→kindA) deprecated, new 1225 (→kindA2) present
    const classRows = await pgPool.query(
      `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2`,
      [ind, CLASSIFICATION],
    );
    expect(classRows.rows).toHaveLength(1);
    expect(classRows.rows[0].rh_object_uid).toBe(kindA2);
  }, 20000);

  it("reclassify to an incompatible kind (kindB) is rejected — no swap", async () => {
    const ind = await freshParticipant("indBad");

    await expect(
      invoke(ind, "reclassify", { fromKindUid: kindA, newKindUid: kindB }),
    ).rejects.toThrow(/reclassify blocked|cannot become|can't play/i);

    // classification unchanged — still kindA
    const classRows = await pgPool.query(
      `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2`,
      [ind, CLASSIFICATION],
    );
    expect(classRows.rows).toHaveLength(1);
    expect(classRows.rows[0].rh_object_uid).toBe(kindA);
  }, 20000);

  const classifications = async (ind: Uid) =>
    (
      await pgPool.query(
        `SELECT rh_object_uid, partial_definition, full_definition FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid = $2 ORDER BY length(fact_uid), fact_uid`,
        [ind, CLASSIFICATION],
      )
    ).rows.map((r) => ({
      kind: r.rh_object_uid,
      partial: r.partial_definition,
      full: r.full_definition,
    }));

  it("keeps the individual's description (#1262)", async () => {
    const { uid: ind } = await mintIndividual(factService, {
      name: uniqueName("described"),
      kindUid: kindA,
      kindName: uniqueName("KindA"),
      collectionUid,
      partial_definition: "the one by the door",
      full_definition: "the one by the door",
    });

    await invoke(ind, "reclassify", { fromKindUid: kindA, newKindUid: kindA2 });

    expect(await classifications(ind)).toEqual([
      {
        kind: kindA2,
        partial: "the one by the door",
        full: "the one by the door",
      },
    ]);
  }, 20000);

  it("replaces only the named classification (#1262)", async () => {
    const ind = await createIndividual(
      kindA,
      uniqueName("KindA"),
      uniqueName("twoKinds"),
    );
    await insertFact(
      ind,
      uniqueName("twoKinds"),
      CLASSIFICATION,
      "is classified as a",
      kindB,
      uniqueName("KindB"),
    );

    await invoke(ind, "reclassify", { fromKindUid: kindA, newKindUid: kindA2 });

    expect((await classifications(ind)).map((c) => c.kind).sort()).toEqual(
      [kindA2, kindB].sort(),
    );
  }, 20000);

  it("refuses a kind it isn't classified as, writing nothing (#1262)", async () => {
    const ind = await createIndividual(
      kindA,
      uniqueName("KindA"),
      uniqueName("notB"),
    );

    await expect(
      invoke(ind, "reclassify", { fromKindUid: kindB, newKindUid: kindA2 }),
    ).rejects.toThrow(/isn't classified as/);

    expect((await classifications(ind)).map((c) => c.kind)).toEqual([kindA]);
  }, 20000);
});
