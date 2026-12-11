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
 * reanchor{Begin,End,Point} — content check (#883, T2 child of #852)
 *
 * Implements the #875 design (`systema-relica-ctx/reanchor-design-note.md`):
 * fix a wrong timestamp on an occurrence/state's temporal anchor WITHOUT
 * dragging co-anchored entities off the shared interned point. Mechanism:
 * (a) re-intern / repoint, realized as the `requalify`/`setValue` "replace in
 * place" idiom applied to anchor facts — `deprecate:` the old anchor fact +
 * write a new one to `findOrCreatePoint(corrected)`.
 *
 * SHAPE DECISION (DB-grounded, operator-confirmed): the interpreter guard/if
 * conditions support ONLY exists/not_exists (no string-equality — see
 * `evaluateGuard`), so a single `reanchor(which,…)` selector is NOT
 * DSL-expressible without a new interpreter primitive. Instead THREE straight-
 * line aliases, mirroring the existing three-method temporal-write surface
 * (setOccurrenceBegin/End/Point, also 2069 on 790123):
 *
 *   reanchorBegin(atMs)  → repoint the period's 1384 (begin) fact
 *   reanchorEnd(atMs)    → repoint the period's 1281 (end) fact
 *   reanchorPoint(atMs)  → repoint the occurrence's 4800 (direct point) fact
 *
 * Each: query the CURRENT anchor fact(s) → guard they exist (strict; mirror
 * setOccurrenceEnd) → intern the corrected time via findOrCreatePoint (never a
 * bare point) → deprecate the old anchor fact(s) → write the new anchor to the
 * interned corrected point.
 *
 * Idempotency note: reanchor to the CURRENT time deprecates the old anchor and
 * rewrites to the SAME interned point (findOrCreatePoint reuses it) — a
 * SEMANTIC no-op (exactly one active anchor to the correct point), though the
 * fact_uid churns. A strict 0-fact no-op would require querying on the interned-
 * point result, which crosses the resolveBindings→fact-step phase boundary
 * (#863); deferred. Test 5 asserts the semantic-idempotency property.
 *
 * The CRUX (Test 4): two entities co-anchored to ONE interned point; reanchor
 * one; the other's anchor is UNCHANGED. This is the whole reason for
 * re-intern-over-mutate.
 *
 * The anchor queries exact-match `=4872` / `=4800` (#891, #899), so the
 * subtype cones (5082 expected period; 4872 under 4800) are never swept into
 * the deprecate loop (Tests 7–12).
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot
 * (`yarn workspace @relica/archivist content:check`). It installs nothing,
 * and fails if a method is missing. A failure is a finding about dev content.
 */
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

  const STATE_UID = "790123"; // mount (2069 instance) — mirrors setOccurrenceBegin/End/Point
  const OCCURRENCE_UID = "193671"; // ⊂ 790123
  const POINT_IN_TIME_UID = "550023";
  /** Relica's "time in milliseconds" (under 4690), found by name: its UID is seed-allocated. */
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

    // ----- Fixture: an occurrence kind under 193671 -----
    occurrenceKindName = uniqueName("TestReanchorKind");
    // FactService maintains the kind's lineage cache.
    ({ uid: occurrenceKindUid } = await mintKind(factService, {
      name: occurrenceKindName,
      parentUid: OCCURRENCE_UID,
      parentName: "occurrence",
      collectionUid,
    }));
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

  // helper: the single anchor fact (rel) on owner; returns { factUid, pointUid }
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

  // resolve the occurrence's period uid (4872 rh)
  const periodOf = async (occUid: Uid): Promise<Uid> => {
    const rows = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4872'",
      [occUid],
    );
    return rows[0].rh_object_uid;
  };

  // ---------------------------------------------------------------------------
  // Test 1 — reanchorBegin repoints the period's 1384
  // ---------------------------------------------------------------------------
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
    expect(after!.pointUid).not.toBe(oldPoint); // repointed
    expect(res.returnMap.point).toBe(after!.pointUid);

    // exactly one begin fact remains (old was deprecated/deleted)
    const begins = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1384'",
      [periodUid],
    );
    expect(begins).toHaveLength(1);
    // old anchor fact is gone
    const oldStill = await queryFacts("fact_uid = $1", [before!.factUid]);
    expect(oldStill).toHaveLength(0);
  }, 40000);

  // ---------------------------------------------------------------------------
  // Test 2 — reanchorEnd repoints the period's 1281
  // ---------------------------------------------------------------------------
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

  // ---------------------------------------------------------------------------
  // Test 3 — reanchorPoint repoints 4800, adds NO period lifecycle
  // ---------------------------------------------------------------------------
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

    // exactly one 4800 fact; NO period lifecycle introduced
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

  // ---------------------------------------------------------------------------
  // Test 4 — THE CRUX: interning-safety. Two entities on ONE interned point;
  // reanchor one, the other is not dragged.
  // ---------------------------------------------------------------------------
  it("reanchoring one entity does NOT drag a sibling co-anchored to the same interned point", async () => {
    const occA = await createOccurrence("SharedA");
    const occB = await createOccurrence("SharedB");

    // Intern ONE point P at time T via findOrCreatePoint (dispatched on 550023).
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

    // Manually anchor BOTH A and B to the SAME interned point P (4800).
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

    // Reanchor ONLY A to a different time.
    const t2 = t + 3600_000;
    await invoke(occA, "reanchorPoint", { atMs: t2 });

    // A moved off the shared point…
    const aAfter = await anchorOf(occA, "4800");
    expect(aAfter!.pointUid).not.toBe(sharedPoint);

    // …and B is COMPLETELY UNTOUCHED (same fact_uid, same point).
    const bAfter = await anchorOf(occB, "4800");
    expect(bAfter!.pointUid).toBe(sharedPoint);
    expect(bAfter!.factUid).toBe(bBefore!.factUid);
    // the shared point still exists (not mutated/deleted)
    const pointStill = await findClassificationFactByEntity(sharedPoint);
    expect(pointStill).not.toBeNull();
    expect(pointStill.rh_object_uid).toBe(POINT_IN_TIME_UID);
  }, 45000);

  // ---------------------------------------------------------------------------
  // Test 5 — semantic idempotency: reanchor to the CURRENT time leaves exactly
  // one anchor to the SAME interned point (findOrCreatePoint reuse).
  // ---------------------------------------------------------------------------
  it("reanchorPoint to the current time is a semantic no-op (one anchor, same interned point)", async () => {
    const occUid = await createOccurrence("Idem");

    // Establish an interned anchor at T (via findOrCreatePoint + manual 4800).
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

    // Reanchor to the SAME time → findOrCreatePoint returns the same point.
    await invoke(occUid, "reanchorPoint", { atMs: t });

    const after = await anchorOf(occUid, "4800");
    expect(after!.pointUid).toBe(point); // same interned point
    const points = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4800'",
      [occUid],
    );
    expect(points).toHaveLength(1); // exactly one active anchor
  }, 40000);

  // ---------------------------------------------------------------------------
  // Test 6 — guard-skip when there is no matching anchor (strict, mirror
  // setOccurrenceEnd).
  // ---------------------------------------------------------------------------
  it("guard-skips (0 facts) when the entity has no matching anchor", async () => {
    const occUid = await createOccurrence("NoAnchor");
    // no 4800, no period
    const rPoint = await invoke(occUid, "reanchorPoint", { atMs: Date.now() });
    expect(rPoint.createdFacts ?? []).toHaveLength(0);
    const rBegin = await invoke(occUid, "reanchorBegin", { atMs: Date.now() });
    expect(rBegin.createdFacts ?? []).toHaveLength(0);
  }, 40000);

  // ---------------------------------------------------------------------------
  // Test 7 — 4800 cone over-match regression: reanchorPoint on a PERIOD-anchored
  // entity must guard-skip (a 4872 fact must NOT match via the 4800 subtype
  // cone) and must leave the period linkage untouched.
  // ---------------------------------------------------------------------------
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
    expect(res.createdFacts ?? []).toHaveLength(0); // guard-skip, not corruption

    // period linkage untouched (same fact_uid), begin anchor untouched
    const periodFactAfter = await anchorOf(occUid, "4872");
    expect(periodFactAfter).not.toBeNull();
    expect(periodFactAfter!.factUid).toBe(periodFactBefore!.factUid);
    const beginAfter = await anchorOf(periodUid, "1384");
    expect(beginAfter!.factUid).toBe(beginBefore!.factUid);
    // and no spurious direct 4800 anchor was written
    const points = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4800'",
      [occUid],
    );
    expect(points).toHaveLength(0);
  }, 45000);

  // ---------------------------------------------------------------------------
  // Test 8 — mixed anchoring: an entity with BOTH a direct 4800 point anchor
  // and a 4872 period; reanchorPoint moves ONLY the 4800 anchor.
  // ---------------------------------------------------------------------------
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

    // the direct point anchor moved…
    const pointAfter = await anchorOf(occUid, "4800");
    expect(pointAfter!.pointUid).not.toBe(pointBefore!.pointUid);
    expect(res.returnMap.point).toBe(pointAfter!.pointUid);
    const points = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '4800'",
      [occUid],
    );
    expect(points).toHaveLength(1);
    // …and the period linkage is untouched (same fact_uid)
    const periodFactAfter = await anchorOf(occUid, "4872");
    expect(periodFactAfter!.factUid).toBe(periodFactBefore!.factUid);
  }, 45000);

  // ---------------------------------------------------------------------------
  // Tests 9–12 — 4872 cone over-match regression for Begin/End (#899): a 5082
  // "expected occurrence during period" fact (⊂ 4872) must NOT feed the
  // $periods deprecate loop.
  // ---------------------------------------------------------------------------

  // helper: plant a raw 5082 expected-period fact from owner to period — the
  // #899 collision vector (clarity2's definition-level writer emits 5082).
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

  // helper: donor occurrence with a real 4872 period carrying a 1384 begin
  // anchor (and optionally a 1281 end anchor); returns the period uid.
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

  // Test 9 — mixed Begin: occ with its own 4872 period AND a 5082 fact to a
  // DIFFERENT period; reanchorBegin moves only the 4872 period's 1384.
  it("reanchorBegin on a 4872+5082 mixed entity moves only the 4872 period begin; the 5082 period begin survives", async () => {
    // meaningfulness guard: 5082 must be in the Redis 4872 cone, or the bare
    // pre-fix query would never have over-matched and this test is vacuous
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

    // own period's begin moved…
    const ownBeginAfter = await anchorOf(ownPeriod, "1384");
    expect(ownBeginAfter).not.toBeNull();
    expect(ownBeginAfter!.factUid).not.toBe(ownBeginBefore!.factUid);
    expect(res.returnMap.point).toBe(ownBeginAfter!.pointUid);
    const ownBegins = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1384'",
      [ownPeriod],
    );
    expect(ownBegins).toHaveLength(1);
    // …and the 5082 period's begin SURVIVES untouched (the #899 regression)
    const otherBeginAfter = await anchorOf(otherPeriod, "1384");
    expect(otherBeginAfter).not.toBeNull();
    expect(otherBeginAfter!.factUid).toBe(otherBeginBefore!.factUid);
  }, 45000);

  // Test 10 — subtype-only Begin: occ whose ONLY period linkage is 5082;
  // reanchorBegin guard-skips and touches nothing.
  it("reanchorBegin on a 5082-only entity guard-skips — the expected period begin survives", async () => {
    const occUid = await createOccurrence("SubtypeOnlyBegin");
    const t1 = Date.now();
    const otherPeriod = await donorPeriod("DonorBeginSkip", t1);
    await plantExpectedPeriod(occUid, otherPeriod);

    const beginBefore = await anchorOf(otherPeriod, "1384");
    expect(beginBefore).not.toBeNull();

    const res = await invoke(occUid, "reanchorBegin", { atMs: t1 + 3600_000 });
    expect(res.createdFacts ?? []).toHaveLength(0); // guard-skip, not corruption

    const beginAfter = await anchorOf(otherPeriod, "1384");
    expect(beginAfter).not.toBeNull();
    expect(beginAfter!.factUid).toBe(beginBefore!.factUid);
  }, 45000);

  // Test 11 — mixed End: analog of Test 9 for the 1281 anchor.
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

    // own period's end moved…
    const ownEndAfter = await anchorOf(ownPeriod, "1281");
    expect(ownEndAfter).not.toBeNull();
    expect(ownEndAfter!.factUid).not.toBe(ownEndBefore!.factUid);
    expect(res.returnMap.point).toBe(ownEndAfter!.pointUid);
    const ownEnds = await queryFacts(
      "lh_object_uid = $1 AND rel_type_uid = '1281'",
      [ownPeriod],
    );
    expect(ownEnds).toHaveLength(1);
    // …and the 5082 period's end SURVIVES untouched
    const otherEndAfter = await anchorOf(otherPeriod, "1281");
    expect(otherEndAfter).not.toBeNull();
    expect(otherEndAfter!.factUid).toBe(otherEndBefore!.factUid);
  }, 45000);

  // Test 12 — subtype-only End: analog of Test 10 for the 1281 anchor.
  it("reanchorEnd on a 5082-only entity guard-skips — the expected period end survives", async () => {
    const occUid = await createOccurrence("SubtypeOnlyEnd");
    const t1 = Date.now();
    const otherPeriod = await donorPeriod("DonorEndSkip", t1, t1 + 1000);
    await plantExpectedPeriod(occUid, otherPeriod);

    const endBefore = await anchorOf(otherPeriod, "1281");
    expect(endBefore).not.toBeNull();

    const res = await invoke(occUid, "reanchorEnd", { atMs: t1 + 3600_000 });
    expect(res.createdFacts ?? []).toHaveLength(0); // guard-skip, not corruption

    const endAfter = await anchorOf(otherPeriod, "1281");
    expect(endAfter).not.toBeNull();
    expect(endAfter!.factUid).toBe(endBefore!.factUid);
  }, 45000);
});
