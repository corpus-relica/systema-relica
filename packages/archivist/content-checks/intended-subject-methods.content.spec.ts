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
  mintIndividual,
  nonLibraryCollectionsSql,
} from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";
import { Uid, isUid } from "@relica/types";

const STATE_KIND_UID = "790123";
const ACTIVITY_KIND_UID = "193437";
const PHYSICAL_OBJECT_UID = "730044";

const BINARY_INDIVIDUAL_REL = "4658";
const BEING_IN_STATE_REL = "5448";
const ADOPTER_OF_STATE_ROLE = "5450";
const OBJECTIVE_ROLE = "5114";
const ADOPTED_STATE_ROLE = "5451";

const INTENDED_REL_NAME = "intended being in state";
const INTENDED_REL_PARTIAL_DEFINITION =
  "that indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided";
const INTENDED_REL_FULL_DEFINITION = `is a binary relation between individual things ${INTENDED_REL_PARTIAL_DEFINITION}`;

const REQUIRED_METHODS: Array<{ kindUid: Uid; name: string }> = [
  { kindUid: STATE_KIND_UID, name: "setIntendedSubject" },
  { kindUid: STATE_KIND_UID, name: "getIntendedSubject" },
  { kindUid: PHYSICAL_OBJECT_UID, name: "getCurrentStates" },
];

describe("Intended-subject methods — content check (#1016)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  let collectionUid: Uid;
  let mintCollectionUid: Uid;
  let intendedRel: Uid;

  let goalUid: Uid;
  let occGoalUid: Uid;
  let subjectUid: Uid;
  let subject2Uid: Uid;
  let actualStateUid: Uid;

  const suffix = `is1016_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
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

  const resolveMintCollection = async (): Promise<Uid> => {
    const res = await pgPool.query(
      `SELECT collection_uid FROM facts
       WHERE collection_name IN ('Marc''s Facts', 'Marc’s Facts') AND collection_uid IS NOT NULL
       GROUP BY collection_uid ORDER BY COUNT(*) DESC LIMIT 1`,
    );
    return res.rows.length ? res.rows[0].collection_uid : collectionUid;
  };

  const resolveIntendedRel = async (): Promise<Uid> => {
    const res = await pgPool.query(
      "SELECT lh_object_uid FROM facts WHERE rel_type_uid = '1146' AND lh_object_name = $1 AND rh_object_uid = $2 LIMIT 1",
      [INTENDED_REL_NAME, BINARY_INDIVIDUAL_REL],
    );
    if (res.rows.length === 0) {
      throw new Error(
        `Content check: relation kind '${INTENDED_REL_NAME}' ⊂ ${BINARY_INDIVIDUAL_REL} is not defined in the database checked`,
      );
    }
    return res.rows[0].lh_object_uid;
  };

  const invokeOn = async (
    entityUid: Uid,
    methodName: string,
    params: Record<string, unknown> = {},
  ): Promise<any> => {
    const result: ResolvedResult = await runtime.invoke(
      entityUid,
      methodName,
      params,
      [collectionUid],
      collectionUid,
    );
    return unwrap(result);
  };

  const intendedFactsOf = async (goal: Uid): Promise<any[]> =>
    queryFacts("rh_object_uid = $1 AND rel_type_uid = $2", [goal, intendedRel]);

  const subjectsOf = async (goal: Uid): Promise<Uid[]> => {
    const r = await invokeOn(goal, "getIntendedSubject");
    return (r.returnMap?.subjects ?? []).sort();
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
    gellishBaseService = new GellishBaseService(graphService, cacheService);
    (linearizationService as any).gellishBaseService = gellishBaseService;

    uidService = new UIDService(graphService);
    await uidService.onModuleInit();

    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      { deleteEntity: jest.fn() } as any,
      uidService,
      null as any,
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

    mintCollectionUid = await resolveMintCollection();
    intendedRel = await resolveIntendedRel();

    goalUid = await createIndividual(
      STATE_KIND_UID,
      "state",
      uniqueName("RoofFixedGoal"),
    );
    occGoalUid = await createIndividual(
      ACTIVITY_KIND_UID,
      "activity",
      uniqueName("OccGoal"),
    );
    subjectUid = await createIndividual(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("Roof"),
    );
    subject2Uid = await createIndividual(
      PHYSICAL_OBJECT_UID,
      "physical object",
      uniqueName("Gutter"),
    );
    actualStateUid = await createIndividual(
      STATE_KIND_UID,
      "state",
      uniqueName("GutterCloggedState"),
    );
  }, 120000);

  afterAll(async () => {
    if (graphService) {
      try {
        await (graphService as any)?.pgPool?.end?.();
      } catch {}
    }
    if (pgPool) await pgPool.end();
    if (redis) redis.disconnect();
  });

  const itWithTimeout = (
    name: string,
    fn: () => Promise<void>,
    timeout?: number,
  ) => it(name, fn, timeout ?? 30000);

  itWithTimeout(
    "defines `intended being in state` ⊂ 4658 with 5944→5450 / 5945→5114 and the definition on the 1146 fact",
    async () => {
      expect(isUid(intendedRel)).toBe(true);

      const spec = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = '1146'",
        [intendedRel],
      );
      expect(spec.length).toBe(1);
      expect(spec[0].rh_object_uid).toBe(BINARY_INDIVIDUAL_REL);
      expect(String(spec[0].lh_object_name)).toBe(INTENDED_REL_NAME);
      expect(String(spec[0].partial_definition)).toBe(
        INTENDED_REL_PARTIAL_DEFINITION,
      );
      expect(String(spec[0].full_definition)).toBe(
        INTENDED_REL_FULL_DEFINITION,
      );
      expect(spec[0].collection_uid).toBe(mintCollectionUid);

      const r1 = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = '5944'",
        [intendedRel],
      );
      expect(r1.length).toBe(1);
      expect(r1[0].rh_object_uid).toBe(ADOPTER_OF_STATE_ROLE);

      const r2 = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = '5945'",
        [intendedRel],
      );
      expect(r2.length).toBe(1);
      expect(r2[0].rh_object_uid).toBe(OBJECTIVE_ROLE);
      expect(r2[0].rh_object_uid).not.toBe(ADOPTED_STATE_ROLE);

      const roles = await gellishBaseService.getRequiredRoles(intendedRel);
      expect(roles.role1?.uid).toBe(ADOPTER_OF_STATE_ROLE);
      expect(roles.role1?.definedOn).toBe(intendedRel);
      expect(roles.role2?.uid).toBe(OBJECTIVE_ROLE);
      expect(roles.role2?.definedOn).toBe(intendedRel);
    },
  );

  itWithTimeout(
    "defines `intended being in state` ⊂ 4658 exactly once",
    async () => {
      const rows = await queryFacts(
        "rel_type_uid = '1146' AND lh_object_name = $1 AND rh_object_uid = $2",
        [INTENDED_REL_NAME, BINARY_INDIVIDUAL_REL],
      );
      expect(rows.length).toBe(1);
    },
  );

  itWithTimeout(
    "defines both methods on 790123, exactly once each",
    async () => {
      for (const name of ["setIntendedSubject", "getIntendedSubject"]) {
        const def = await registry.lookup(STATE_KIND_UID, name);
        expect(def).toBeTruthy();
        const rows = await queryFacts(
          `rel_type_uid = '1225' AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
          [name],
        );
        expect(rows.length).toBe(1);
        const wiring = await queryFacts(
          "rel_type_uid = '2069' AND lh_object_uid = $1 AND rh_object_name = $2",
          [STATE_KIND_UID, name],
        );
        expect(wiring.length).toBe(1);
      }
    },
  );

  itWithTimeout(
    "getIntendedSubject is empty before any subject is set",
    async () => {
      expect(await subjectsOf(goalUid)).toEqual([]);
    },
  );

  itWithTimeout(
    "setIntendedSubject writes `subject > rel > goal` (adopter-first), asserts NO 5448 occupancy, returns the subject",
    async () => {
      const r = await invokeOn(goalUid, "setIntendedSubject", {
        subjectUid,
      });
      expect(r.returnMap?.subject).toBe(subjectUid);
      expect((r.createdFacts ?? []).length).toBe(1);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.length).toBe(1);
      expect(rows[0].lh_object_uid).toBe(subjectUid);
      expect(rows[0].rel_type_uid).toBe(intendedRel);
      expect(rows[0].rh_object_uid).toBe(goalUid);

      const reversed = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [goalUid, intendedRel],
      );
      expect(reversed.length).toBe(0);

      const occupancy = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [subjectUid, BEING_IN_STATE_REL],
      );
      expect(occupancy.length).toBe(0);

      expect(await subjectsOf(goalUid)).toEqual([subjectUid]);
    },
    60000,
  );

  itWithTimeout(
    "setIntendedSubject is duplicate-safe: re-linking the same subject is a no-op",
    async () => {
      const r = await invokeOn(goalUid, "setIntendedSubject", {
        subjectUid,
      });
      expect(r.returnMap?.subject).toBe(subjectUid);
      expect(r.createdFacts ?? []).toEqual([]);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.length).toBe(1);
      expect(await subjectsOf(goalUid)).toEqual([subjectUid]);
    },
  );

  itWithTimeout(
    "setIntendedSubject accumulates: a second subject adds a second fact and the reader returns both",
    async () => {
      const r = await invokeOn(goalUid, "setIntendedSubject", {
        subjectUid: subject2Uid,
      });
      expect(r.returnMap?.subject).toBe(subject2Uid);
      expect((r.createdFacts ?? []).length).toBe(1);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.map((x) => x.lh_object_uid).sort()).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
    },
  );

  itWithTimeout(
    "intended-subject and actual-occupancy facts coexist without cross-talk (sibling ⊥ 5448)",
    async () => {
      await insertFact(
        subject2Uid,
        uniqueName("Gutter"),
        BEING_IN_STATE_REL,
        "being in state",
        actualStateUid,
        uniqueName("GutterCloggedState"),
      );
      await insertFact(
        subjectUid,
        uniqueName("Roof"),
        BEING_IN_STATE_REL,
        "being in state",
        goalUid,
        uniqueName("RoofFixedGoal"),
      );

      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
      expect(await subjectsOf(actualStateUid)).toEqual([]);

      const s2 = await invokeOn(subject2Uid, "getCurrentStates");
      const s2States = s2.returnMap?.currentStates ?? [];
      expect(s2States).toContain(actualStateUid);
      expect(s2States).not.toContain(goalUid);

      const s1 = await invokeOn(subjectUid, "getCurrentStates");
      const s1States = s1.returnMap?.currentStates ?? [];
      expect(s1States).toEqual([goalUid]);

      const s1Occ = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [subjectUid, BEING_IN_STATE_REL],
      );
      expect(s1Occ.length).toBe(1);
      expect(s1Occ[0].rh_object_uid).toBe(goalUid);
    },
    60000,
  );

  itWithTimeout(
    "single 790123 wiring dispatches on an occurrence-classified individual too",
    async () => {
      expect(await subjectsOf(occGoalUid)).toEqual([]);

      const r = await invokeOn(occGoalUid, "setIntendedSubject", {
        subjectUid,
      });
      expect(r.returnMap?.subject).toBe(subjectUid);
      expect((r.createdFacts ?? []).length).toBe(1);

      expect(await subjectsOf(occGoalUid)).toEqual([subjectUid]);
      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
    },
    60000,
  );
});
