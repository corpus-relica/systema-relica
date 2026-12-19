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
  mintIndividual,
  nonLibraryCollectionsSql,
} from "../test/e2e/harness";
import { withRealValidation } from "../test/e2e/method-services";
import { Uid, isUid } from "@relica/types";

const STATE_KIND_UID = "790123";
const OCCURRENCE_KIND_UID = "193671";
const ACTIVITY_KIND_UID = "193437";

const DEADLINE_REL = "4871";
const PERIOD_REL = "4872";
const PERIOD_BEGIN_REL = "1384";
const PERIOD_END_REL = "1281";
const VALUE_REL = "5025";

const DEADLINE_METHOD_NAMES = ["setDeadline", "getDeadline"];

const REQUIRED_METHODS = [
  { kindUid: STATE_KIND_UID, name: "setDeadline" },
  { kindUid: STATE_KIND_UID, name: "getDeadline" },
  { kindUid: OCCURRENCE_KIND_UID, name: "getPoint" },
  { kindUid: "2064", name: "openPeriod" },
  { kindUid: "550023", name: "findOrCreatePoint" },
  { kindUid: STATE_KIND_UID, name: "setOccurrencePeriod" },
];

describe("Intended-deadline methods — content check (#1015)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  let collectionUid: Uid;
  let activityName: string;

  let taskUid: Uid;
  let stateEntityUid: Uid;

  const suffix = `dl1015_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const MS_OFFSET = (Date.now() % 100000) * 1000;
  const FROM1 = Date.UTC(2026, 8, 1, 9, 0, 0) + MS_OFFSET;
  const DUE1 = Date.UTC(2026, 8, 5, 17, 0, 0) + MS_OFFSET;
  const DUE2 = Date.UTC(2026, 8, 12, 17, 0, 0) + MS_OFFSET;
  const FROM_B = Date.UTC(2026, 9, 1, 9, 0, 0) + MS_OFFSET;
  const DUE_B = Date.UTC(2026, 9, 3, 17, 0, 0) + MS_OFFSET;
  const OCC_BEGIN = Date.UTC(2026, 8, 2, 10, 0, 0) + MS_OFFSET;
  const OCC_END = Date.UTC(2026, 8, 2, 16, 0, 0) + MS_OFFSET;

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

  const deadlineFactsOf = async (uid: Uid): Promise<any[]> =>
    queryFacts("lh_object_uid = $1 AND rel_type_uid = $2", [uid, DEADLINE_REL]);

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

    const actRows = await pgPool.query(
      `SELECT lh_object_name FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = '1146' LIMIT 1`,
      [ACTIVITY_KIND_UID],
    );
    if (actRows.rows.length === 0) {
      throw new Error(
        `Content check: library activity kind ${ACTIVITY_KIND_UID} not found in the database checked`,
      );
    }
    activityName = String(actRows.rows[0].lh_object_name);

    taskUid = await createIndividual(
      ACTIVITY_KIND_UID,
      activityName,
      uniqueName("TestTask"),
    );
    stateEntityUid = await createIndividual(
      STATE_KIND_UID,
      "state",
      uniqueName("TestState"),
    );
  }, 120000);

  afterAll(async () => {
    if (pgPool) await pgPool.end();
    if (redis) redis.disconnect();
  });

  const itWithTimeout = (
    name: string,
    fn: () => Promise<void>,
    timeout?: number,
  ) => it(name, fn, timeout ?? 30000);

  itWithTimeout(
    "both methods are defined on 790123, exactly once each",
    async () => {
      for (const name of DEADLINE_METHOD_NAMES) {
        const def = await registry.lookup(STATE_KIND_UID, name);
        expect(def).toBeTruthy();
        const rows = await queryFacts(
          `rel_type_uid = '1225' AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
          [name],
        );
        expect(rows.length).toBe(1);
      }
    },
  );

  itWithTimeout("getDeadline is empty before any deadline is set", async () => {
    const r = await invokeOn(taskUid, "getDeadline");
    expect(r.returnMap?.periods ?? []).toEqual([]);
    expect(r.returnMap?.duePoints ?? []).toEqual([]);
    expect(r.returnMap?.dueValues ?? []).toEqual([]);
  });

  let period1: number;
  let duePoint1: number;
  let beginPoint1: number;

  itWithTimeout(
    "setDeadline mints the deadline period [fromMs → dueMs] and getDeadline round-trips it",
    async () => {
      const r = await invokeOn(taskUid, "setDeadline", {
        fromMs: FROM1,
        dueMs: DUE1,
      });
      expect(r.guardSkipped).toBeUndefined();
      period1 = r.returnMap?.period;
      duePoint1 = r.returnMap?.duePoint;
      expect(isUid(period1)).toBe(true);
      expect(isUid(duePoint1)).toBe(true);

      const anchors = await deadlineFactsOf(taskUid);
      expect(anchors.length).toBe(1);
      expect(anchors[0].rh_object_uid).toBe(period1);
      expect(String(anchors[0].rh_object_name)).toBe(`period·${FROM1}`);

      const actual = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [taskUid, PERIOD_REL],
      );
      expect(actual.length).toBe(0);

      const begin = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [period1, PERIOD_BEGIN_REL],
      );
      expect(begin.length).toBe(1);
      beginPoint1 = begin[0].rh_object_uid;
      const end = await queryFacts("lh_object_uid = $1 AND rel_type_uid = $2", [
        period1,
        PERIOD_END_REL,
      ]);
      expect(end.length).toBe(1);
      expect(end[0].rh_object_uid).toBe(duePoint1);

      const dueVal = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [duePoint1, VALUE_REL],
      );
      expect(dueVal.length).toBe(1);
      expect(Number(dueVal[0].rh_object_name)).toBe(DUE1);

      const g = await invokeOn(taskUid, "getDeadline");
      expect(g.returnMap?.periods ?? []).toEqual([period1]);
      expect(g.returnMap?.duePoints ?? []).toEqual([duePoint1]);
      const valueUids = g.returnMap?.dueValues ?? [];
      expect(valueUids.length).toBe(1);
      expect(valueUids[0]).toBe(dueVal[0].rh_object_uid);
    },
    60000,
  );

  itWithTimeout(
    "setDeadline again deprecates the prior 4871 fact (reschedule replaces in place, points interned)",
    async () => {
      const before = await deadlineFactsOf(taskUid);
      const oldFactUid = before[0].fact_uid;

      const r = await invokeOn(taskUid, "setDeadline", {
        fromMs: FROM1,
        dueMs: DUE2,
      });
      expect(r.guardSkipped).toBeUndefined();
      const period2 = r.returnMap?.period;
      const duePoint2 = r.returnMap?.duePoint;
      expect(isUid(period2)).toBe(true);
      expect(period2).not.toBe(period1);
      expect(duePoint2).not.toBe(duePoint1);

      const anchors = await deadlineFactsOf(taskUid);
      expect(anchors.length).toBe(1);
      expect(anchors[0].rh_object_uid).toBe(period2);
      expect(anchors[0].fact_uid).not.toBe(oldFactUid);
      const oldRow = await queryFacts("fact_uid = $1", [oldFactUid]);
      expect(oldRow.length).toBe(0);

      const begin2 = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [period2, PERIOD_BEGIN_REL],
      );
      expect(begin2.length).toBe(1);
      expect(begin2[0].rh_object_uid).toBe(beginPoint1);

      const g = await invokeOn(taskUid, "getDeadline");
      expect(g.returnMap?.periods ?? []).toEqual([period2]);
      expect(g.returnMap?.duePoints ?? []).toEqual([duePoint2]);
    },
    60000,
  );

  itWithTimeout(
    "setDeadline guard-skips on dueMs < fromMs, leaving the existing deadline untouched",
    async () => {
      const before = await deadlineFactsOf(taskUid);
      expect(before.length).toBe(1);
      const keptFactUid = before[0].fact_uid;

      const r = await invokeOn(taskUid, "setDeadline", {
        fromMs: DUE2,
        dueMs: FROM1,
      });
      expect(r.guardSkipped).toBe(true);
      expect(r.createdFacts ?? []).toEqual([]);

      const after = await deadlineFactsOf(taskUid);
      expect(after.length).toBe(1);
      expect(after[0].fact_uid).toBe(keptFactUid);
    },
  );

  itWithTimeout(
    "deadline and actual extent coexist without cross-talk (4871 ⊥ 4872 siblings)",
    async () => {
      const r = await invokeOn(taskUid, "setOccurrencePeriod", {
        beginMs: OCC_BEGIN,
        endMs: OCC_END,
      });
      const occPeriod =
        r.returnMap?.period ?? Object.values(r.returnMap ?? {})[0];
      expect(isUid(occPeriod)).toBe(true);

      const deadlineAnchors = await deadlineFactsOf(taskUid);
      expect(deadlineAnchors.length).toBe(1);
      const deadlinePeriod = deadlineAnchors[0].rh_object_uid;

      const g = await invokeOn(taskUid, "getDeadline");
      expect(g.returnMap?.periods ?? []).toEqual([deadlinePeriod]);
      expect(g.returnMap?.periods ?? []).not.toContain(occPeriod);

      const p = await invokeOn(taskUid, "getPeriod");
      const periods = p.returnMap?.periods ?? [];
      expect(periods).toContain(occPeriod);
      expect(periods).not.toContain(deadlinePeriod);
    },
    60000,
  );

  itWithTimeout(
    "getPoint (=4800 exact) returns only direct points — never 4871/4872 period anchors",
    async () => {
      const POINT_MS = Date.UTC(2026, 8, 2, 12, 0, 0) + MS_OFFSET;
      const s = await invokeOn(taskUid, "setOccurrencePoint", {
        atMs: POINT_MS,
      });
      const pointUid =
        s.returnMap?.point ?? Object.values(s.returnMap ?? {})[0];
      expect(isUid(pointUid)).toBe(true);

      const deadlineAnchors = await deadlineFactsOf(taskUid);
      const deadlinePeriod = deadlineAnchors[0].rh_object_uid;
      const extents = await queryFacts(
        "lh_object_uid = $1 AND rel_type_uid = $2",
        [taskUid, PERIOD_REL],
      );
      const extentPeriod = extents[0].rh_object_uid;

      const g = await invokeOn(taskUid, "getPoint");
      const points = g.returnMap?.points ?? [];
      expect(points).toEqual([pointUid]);
      expect(points).not.toContain(deadlinePeriod);
      expect(points).not.toContain(extentPeriod);
    },
    60000,
  );

  itWithTimeout(
    "single 790123 wiring dispatches on a state-classified individual too",
    async () => {
      const r = await invokeOn(stateEntityUid, "setDeadline", {
        fromMs: FROM_B,
        dueMs: DUE_B,
      });
      expect(r.guardSkipped).toBeUndefined();
      const period = r.returnMap?.period;
      const duePoint = r.returnMap?.duePoint;
      expect(isUid(period)).toBe(true);

      const g = await invokeOn(stateEntityUid, "getDeadline");
      expect(g.returnMap?.periods ?? []).toEqual([period]);
      expect(g.returnMap?.duePoints ?? []).toEqual([duePoint]);
    },
    60000,
  );
});
