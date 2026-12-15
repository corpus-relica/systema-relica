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

describe("reanchor{Begin,End,Point} — content check (#883)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let typeDetector: TypeDetectorService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;

  const STATE_UID = "790123";
  const OCCURRENCE_UID = "193671";
  const POINT_IN_TIME_UID = "550023";
  let MS_UNIT_UID: Uid;

  const REQUIRED_METHODS = [
    { kindUid: STATE_UID, name: "reanchorBegin" },
    { kindUid: STATE_UID, name: "reanchorEnd" },
    { kindUid: STATE_UID, name: "reanchorPoint" },
  ];

  let collectionUid: Uid;
  let occurrenceKindUid: Uid;
  let occurrenceKindName: string;

  const suffix = `reanchor_e2e_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;
  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${where}`,
      params,
    );
    return res.rows;
  };

  const findClassificationFactByEntity = async (
    entityUid: Uid,
  ): Promise<any | null> => {
    const rows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1225'",
      [entityUid],
    );
    return rows[0] ?? null;
  };

  const createOccurrence = async (prefix: string): Promise<Uid> => {
    const name = uniqueName(prefix);
    const res: any = await runtime.invoke(
      occurrenceKindUid,
      "createOccurrence",
      { name, kindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(res);
    return raw.returnMap?.newEntity;
  };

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
    return unwrap(resolved);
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

    const msRows = await pgPool.query(
      `SELECT lh_object_uid FROM facts
        WHERE rel_type_uid = '1146' AND rh_object_uid = '4690'
          AND lh_object_name = 'time in milliseconds'`,
    );
    if (msRows.rows.length !== 1) {
      throw new Error(
        `Content check: expected one "time in milliseconds" under 4690 in the database checked, found ${msRows.rows.length}`,
      );
    }
    MS_UNIT_UID = msRows.rows[0].lh_object_uid;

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

    const entityStub = { deleteEntity: jest.fn() } as any;
    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      entityStub,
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

    occurrenceKindName = uniqueName("TestReanchorKind");
    ({ uid: occurrenceKindUid } = await mintKind(factService, {
      name: occurrenceKindName,
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    }));
  }, 30000);

  afterAll(async () => {
    if (graphService) {
      try {
        await (graphService as any)?.pgPool?.end?.();
      } catch {}
    }
    if (redis) {
      try {
        redis.disconnect();
      } catch {}
    }
    if (pgPool) {
      try {
        await pgPool.end();
      } catch {}
    }
  }, 15000);

  const anchorOf = async (
    ownerUid: Uid,
    rel: Uid,
  ): Promise<{ factUid: Uid; pointUid: Uid } | null> => {
    const rows = await queryFacts("lh_object_uid = $1 AND rel_type_uid = $2", [
      ownerUid,
      rel,
    ]);
    if (rows.length === 0) return null;
    return {
      factUid: rows[0].fact_uid,
      pointUid: rows[0].rh_object_uid,
    };
  };

  const periodOf = async (occUid: Uid): Promise<Uid> => {
    const rows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4872'",
      [occUid],
    );
    return rows[0].rh_object_uid;
  };

  it("reanchorBegin deprecates the old 1384 fact and repoints begin to the corrected point", async () => {
    const occUid = await createOccurrence("Begin");
    const t1 = Date.now();
    await invoke(occUid, "setOccurrenceBegin", { atMs: t1 });
    const periodUid = await periodOf(occUid);

    const before = await anchorOf(periodUid, "1384");
    expect(before).not.toBeNull();
    const oldPoint = before!.pointUid;

    const t2 = t1 + 3600_000;
    const res = await invoke(occUid, "reanchorBegin", { atMs: t2 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const after = await anchorOf(periodUid, "1384");
    expect(after).not.toBeNull();
    expect(after!.pointUid).not.toBe(oldPoint);
    expect(res.returnMap.point).toBe(after!.pointUid);

    const begins = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1384'",
      [periodUid],
    );
    expect(begins).toHaveLength(1);
    const oldStill = await queryFacts("fact_uid = $1", [before!.factUid]);
    expect(oldStill).toHaveLength(0);
  }, 40000);

  it("reanchorEnd deprecates the old 1281 fact and repoints end to the corrected point", async () => {
    const occUid = await createOccurrence("End");
    const t1 = Date.now();
    await invoke(occUid, "setOccurrenceBegin", { atMs: t1 });
    const periodUid = await periodOf(occUid);
    await invoke(occUid, "setOccurrenceEnd", { atMs: t1 + "1000" });

    const before = await anchorOf(periodUid, "1281");
    expect(before).not.toBeNull();
    const oldPoint = before!.pointUid;

    const t3 = t1 + 7200_000;
    const res = await invoke(occUid, "reanchorEnd", { atMs: t3 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const after = await anchorOf(periodUid, "1281");
    expect(after!.pointUid).not.toBe(oldPoint);
    expect(res.returnMap.point).toBe(after!.pointUid);

    const ends = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1281'",
      [periodUid],
    );
    expect(ends).toHaveLength(1);
  }, 40000);

  it("reanchorPoint repoints the 4800 fact and adds no 4872/1384/1281 (do-not-touch 4800)", async () => {
    const occUid = await createOccurrence("Point");
    const t1 = Date.now();
    await invoke(occUid, "setOccurrencePoint", { atMs: t1 });

    const before = await anchorOf(occUid, "4800");
    expect(before).not.toBeNull();
    const oldPoint = before!.pointUid;

    const t2 = t1 + 3600_000;
    const res = await invoke(occUid, "reanchorPoint", { atMs: t2 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const after = await anchorOf(occUid, "4800");
    expect(after!.pointUid).not.toBe(oldPoint);
    expect(res.returnMap.point).toBe(after!.pointUid);

    const points = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4800'",
      [occUid],
    );
    expect(points).toHaveLength(1);
    const periodFacts = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid IN ('4872', '1384', '1281')",
      [occUid],
    );
    expect(periodFacts).toHaveLength(0);
  }, 40000);

  it("reanchoring one entity does NOT drag a sibling co-anchored to the same interned point", async () => {
    const occA = await createOccurrence("SharedA");
    const occB = await createOccurrence("SharedB");

    const t = Date.now();
    const pRes: any = await runtime.invoke(
      POINT_IN_TIME_UID,
      "findOrCreatePoint",
      { valueMs: t, unitUid: MS_UNIT_UID, unitName: "time in milliseconds" },
      [collectionUid],
      collectionUid,
    );
    const pRaw = unwrap(pRes);
    const sharedPoint = pRaw.returnMap.point ?? pRaw.returnMap;

    await insertFacts(
      factService,
      [occA, occB].map((occUid) => ({
        lh_object_uid: occUid,
        lh_object_name: uniqueName("occ"),
        rel_type_uid: "4800",
        rel_type_name: "is located in time at",
        rh_object_uid: sharedPoint,
        rh_object_name: "point",
        collection_uid: collectionUid,
      })),
    );

    const bBefore = await anchorOf(occB, "4800");
    expect(bBefore!.pointUid).toBe(sharedPoint);

    const t2 = t + 3600_000;
    await invoke(occA, "reanchorPoint", { atMs: t2 });

    const aAfter = await anchorOf(occA, "4800");
    expect(aAfter!.pointUid).not.toBe(sharedPoint);

    const bAfter = await anchorOf(occB, "4800");
    expect(bAfter!.pointUid).toBe(sharedPoint);
    expect(bAfter!.factUid).toBe(bBefore!.factUid);
    const pointStill = await findClassificationFactByEntity(sharedPoint);
    expect(pointStill).not.toBeNull();
    expect(pointStill.rh_object_uid).toBe(POINT_IN_TIME_UID);
  }, 45000);

  it("reanchorPoint to the current time is a semantic no-op (one anchor, same interned point)", async () => {
    const occUid = await createOccurrence("Idem");

    const t = Date.now();
    const pRes: any = await runtime.invoke(
      POINT_IN_TIME_UID,
      "findOrCreatePoint",
      { valueMs: t, unitUid: MS_UNIT_UID, unitName: "time in milliseconds" },
      [collectionUid],
      collectionUid,
    );
    const pRaw = unwrap(pRes);
    const point = pRaw.returnMap.point ?? pRaw.returnMap;

    await insertFacts(factService, [
      {
        lh_object_uid: occUid,
        lh_object_name: uniqueName("occ"),
        rel_type_uid: "4800",
        rel_type_name: "is located in time at",
        rh_object_uid: point,
        rh_object_name: "point",
        collection_uid: collectionUid,
      },
    ]);

    await invoke(occUid, "reanchorPoint", { atMs: t });

    const after = await anchorOf(occUid, "4800");
    expect(after!.pointUid).toBe(point);
    const points = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4800'",
      [occUid],
    );
    expect(points).toHaveLength(1);
  }, 40000);

  it("guard-skips (0 facts) when the entity has no matching anchor", async () => {
    const occUid = await createOccurrence("NoAnchor");
    const rPoint = await invoke(occUid, "reanchorPoint", { atMs: Date.now() });
    expect(rPoint.createdFacts ?? []).toHaveLength(0);
    const rBegin = await invoke(occUid, "reanchorBegin", { atMs: Date.now() });
    expect(rBegin.createdFacts ?? []).toHaveLength(0);
  }, 40000);

  it("reanchorPoint on a period-anchored entity guard-skips — the 4872 period linkage survives", async () => {
    const occUid = await createOccurrence("PeriodSafe");
    const t1 = Date.now();
    await invoke(occUid, "setOccurrenceBegin", { atMs: t1 });
    const periodUid = await periodOf(occUid);

    const periodFactBefore = await anchorOf(occUid, "4872");
    expect(periodFactBefore).not.toBeNull();
    const beginBefore = await anchorOf(periodUid, "1384");
    expect(beginBefore).not.toBeNull();

    const res = await invoke(occUid, "reanchorPoint", { atMs: t1 + 3600_000 });
    expect(res.createdFacts ?? []).toHaveLength(0);

    const periodFactAfter = await anchorOf(occUid, "4872");
    expect(periodFactAfter).not.toBeNull();
    expect(periodFactAfter!.factUid).toBe(periodFactBefore!.factUid);
    const beginAfter = await anchorOf(periodUid, "1384");
    expect(beginAfter!.factUid).toBe(beginBefore!.factUid);
    const points = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4800'",
      [occUid],
    );
    expect(points).toHaveLength(0);
  }, 45000);

  it("on a mixed-anchored entity reanchorPoint moves only the direct 4800 anchor; the 4872 fact survives", async () => {
    const occUid = await createOccurrence("Mixed");
    const t1 = Date.now();
    await invoke(occUid, "setOccurrenceBegin", { atMs: t1 });
    await invoke(occUid, "setOccurrencePoint", { atMs: t1 });

    const periodFactBefore = await anchorOf(occUid, "4872");
    expect(periodFactBefore).not.toBeNull();
    const pointBefore = await anchorOf(occUid, "4800");
    expect(pointBefore).not.toBeNull();

    const res = await invoke(occUid, "reanchorPoint", { atMs: t1 + 3600_000 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const pointAfter = await anchorOf(occUid, "4800");
    expect(pointAfter!.pointUid).not.toBe(pointBefore!.pointUid);
    expect(res.returnMap.point).toBe(pointAfter!.pointUid);
    const points = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4800'",
      [occUid],
    );
    expect(points).toHaveLength(1);
    const periodFactAfter = await anchorOf(occUid, "4872");
    expect(periodFactAfter!.factUid).toBe(periodFactBefore!.factUid);
  }, 45000);

  const plantExpectedPeriod = async (
    ownerUid: Uid,
    periodUid: Uid,
  ): Promise<Uid> => {
    const [row] = await insertFacts(factService, [
      {
        lh_object_uid: ownerUid,
        lh_object_name: uniqueName("occ"),
        rel_type_uid: "5082",
        rel_type_name: "is expected to occur during",
        rh_object_uid: periodUid,
        rh_object_name: "period",
        collection_uid: collectionUid,
      },
    ]);
    return row.fact_uid;
  };

  const donorPeriod = async (
    prefix: string,
    beginMs: number,
    endMs?: number,
  ): Promise<Uid> => {
    const occUid = await createOccurrence(prefix);
    await invoke(occUid, "setOccurrenceBegin", { atMs: beginMs });
    const periodUid = await periodOf(occUid);
    if (endMs !== undefined) {
      await invoke(occUid, "setOccurrenceEnd", { atMs: endMs });
    }
    return periodUid;
  };

  it("reanchorBegin on a 4872+5082 mixed entity moves only the 4872 period begin; the 5082 period begin survives", async () => {
    const cone = await cacheService.allDescendantsOf("4872");
    expect(cone).toContain("5082");

    const occUid = await createOccurrence("MixedBegin");
    const t1 = Date.now();
    await invoke(occUid, "setOccurrenceBegin", { atMs: t1 });
    const ownPeriod = await periodOf(occUid);

    const otherPeriod = await donorPeriod("DonorBegin", t1 + 1000);
    await plantExpectedPeriod(occUid, otherPeriod);

    const ownBeginBefore = await anchorOf(ownPeriod, "1384");
    expect(ownBeginBefore).not.toBeNull();
    const otherBeginBefore = await anchorOf(otherPeriod, "1384");
    expect(otherBeginBefore).not.toBeNull();

    const res = await invoke(occUid, "reanchorBegin", { atMs: t1 + 3600_000 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const ownBeginAfter = await anchorOf(ownPeriod, "1384");
    expect(ownBeginAfter).not.toBeNull();
    expect(ownBeginAfter!.factUid).not.toBe(ownBeginBefore!.factUid);
    expect(res.returnMap.point).toBe(ownBeginAfter!.pointUid);
    const ownBegins = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1384'",
      [ownPeriod],
    );
    expect(ownBegins).toHaveLength(1);
    const otherBeginAfter = await anchorOf(otherPeriod, "1384");
    expect(otherBeginAfter).not.toBeNull();
    expect(otherBeginAfter!.factUid).toBe(otherBeginBefore!.factUid);
  }, 45000);

  it("reanchorBegin on a 5082-only entity guard-skips — the expected period begin survives", async () => {
    const occUid = await createOccurrence("SubtypeOnlyBegin");
    const t1 = Date.now();
    const otherPeriod = await donorPeriod("DonorBeginSkip", t1);
    await plantExpectedPeriod(occUid, otherPeriod);

    const beginBefore = await anchorOf(otherPeriod, "1384");
    expect(beginBefore).not.toBeNull();

    const res = await invoke(occUid, "reanchorBegin", { atMs: t1 + 3600_000 });
    expect(res.createdFacts ?? []).toHaveLength(0);

    const beginAfter = await anchorOf(otherPeriod, "1384");
    expect(beginAfter).not.toBeNull();
    expect(beginAfter!.factUid).toBe(beginBefore!.factUid);
  }, 45000);

  it("reanchorEnd on a 4872+5082 mixed entity moves only the 4872 period end; the 5082 period end survives", async () => {
    const occUid = await createOccurrence("MixedEnd");
    const t1 = Date.now();
    await invoke(occUid, "setOccurrenceBegin", { atMs: t1 });
    const ownPeriod = await periodOf(occUid);
    await invoke(occUid, "setOccurrenceEnd", { atMs: t1 + "1000" });

    const otherPeriod = await donorPeriod("DonorEnd", t1 + 2000, t1 + 3000);
    await plantExpectedPeriod(occUid, otherPeriod);

    const ownEndBefore = await anchorOf(ownPeriod, "1281");
    expect(ownEndBefore).not.toBeNull();
    const otherEndBefore = await anchorOf(otherPeriod, "1281");
    expect(otherEndBefore).not.toBeNull();

    const res = await invoke(occUid, "reanchorEnd", { atMs: t1 + 7200_000 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const ownEndAfter = await anchorOf(ownPeriod, "1281");
    expect(ownEndAfter).not.toBeNull();
    expect(ownEndAfter!.factUid).not.toBe(ownEndBefore!.factUid);
    expect(res.returnMap.point).toBe(ownEndAfter!.pointUid);
    const ownEnds = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1281'",
      [ownPeriod],
    );
    expect(ownEnds).toHaveLength(1);
    const otherEndAfter = await anchorOf(otherPeriod, "1281");
    expect(otherEndAfter).not.toBeNull();
    expect(otherEndAfter!.factUid).toBe(otherEndBefore!.factUid);
  }, 45000);

  it("reanchorEnd on a 5082-only entity guard-skips — the expected period end survives", async () => {
    const occUid = await createOccurrence("SubtypeOnlyEnd");
    const t1 = Date.now();
    const otherPeriod = await donorPeriod("DonorEndSkip", t1, t1 + 1000);
    await plantExpectedPeriod(occUid, otherPeriod);

    const endBefore = await anchorOf(otherPeriod, "1281");
    expect(endBefore).not.toBeNull();

    const res = await invoke(occUid, "reanchorEnd", { atMs: t1 + 3600_000 });
    expect(res.createdFacts ?? []).toHaveLength(0);

    const endAfter = await anchorOf(otherPeriod, "1281");
    expect(endAfter).not.toBeNull();
    expect(endAfter!.factUid).toBe(endBefore!.factUid);
  }, 45000);
});
