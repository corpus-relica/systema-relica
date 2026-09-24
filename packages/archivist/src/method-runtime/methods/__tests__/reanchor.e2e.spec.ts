import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { MethodAuthorService } from '../../method-author.service';
import { QueryService } from '../../../query/query.service';
import { GellishToSQLConverter } from '../../../query/GellishToSQLConverter';
import { QueryResultProcessor } from '../../../query/query-result-processor.service';
import { GraphServicePg } from '../../../graph/graph.service.pg';
import { FactService } from '../../../fact/fact.service';
import { CacheService } from '../../../cache/cache.service';
import { GellishBaseService } from '../../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../../linearization/linearization.service';
import { UIDService } from '../../../uid/uid.service';
import { ConceptService } from '../../../concept/concept.service';
import { TypeDetectorService } from '../../resolution/type-detector';
import { ResolvedResult } from '../../resolution/resolution.types';

/**
 * reanchor{Begin,End,Point} — E2E (#883, T2 child of #852)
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
 * Methods are LEFT DEFINED afterwards (the definition is the deliverable —
 * this spec is how they get authored into the live DB).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('reanchor{Begin,End,Point} — E2E (#883)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let typeDetector: TypeDetectorService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  const STATE_UID = 790123; // mount (2069 instance) — mirrors setOccurrenceBegin/End/Point
  const OCCURRENCE_UID = 193671; // ⊂ 790123
  const POINT_IN_TIME_UID = 550023;
  const MS_UNIT_UID = 1000000023;

  let collectionUid: number;
  let occurrenceKindUid: number;
  let occurrenceKindName: string;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `reanchor_e2e_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;
  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  const findClassificationFactByEntity = async (
    entityUid: number,
  ): Promise<any | null> => {
    const rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225',
      [entityUid],
    );
    return rows[0] ?? null;
  };

  // Seed every fact touching an entity into its Redis facts set (dispatch/cone
  // reads; mirror anchor-methods.e2e). The GEL `query:` inside a method reads
  // Postgres, but seeding keeps caches coherent for repeated invokes.
  const seedRedisFacts = async (entityUid: number): Promise<void> => {
    const all = await queryFacts('lh_object_uid = $1 OR rh_object_uid = $1', [
      entityUid,
    ]);
    for (const f of all) {
      await redis.sadd(`rlc:entity:${entityUid}:facts`, String(f.fact_uid));
    }
  };

  const createOccurrence = async (prefix: string): Promise<number> => {
    const name = uniqueName(prefix);
    const res: any = await runtime.invoke(
      occurrenceKindUid,
      'createOccurrence',
      { name, kindUid: occurrenceKindUid },
      [collectionUid],
      collectionUid,
    );
    const raw = unwrap(res);
    const uid = Number(raw.returnMap?.newEntity);
    createdEntityUids.push(uid);
    createdFactUids.push(...raw.createdFacts);
    const classRow = await findClassificationFactByEntity(uid);
    await redis.sadd(`rlc:entity:${uid}:facts`, String(classRow.fact_uid));
    return uid;
  };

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
    const raw = unwrap(resolved);
    for (const fu of raw?.createdFacts ?? []) createdFactUids.push(Number(fu));
    return raw;
  };

  // ---- the three authored DSLs (source of truth; mirrored into seed 099) ----

  // NOTE (interpreter ordering, #883): resolveBindings has three passes —
  // scalar refs → query bindings → first() bindings. So a `first()` result is
  // NOT available as the LH of a *query* binding (that query runs in pass 2,
  // before first() resolves in pass 3). We therefore use the non-destructured
  // query result `$periods` (an array of period uids) DIRECTLY as the LH of the
  // anchor query (resolveQueryUids fans out over queryResults arrays), and
  // reserve `first($periods)` = `$period` only for the Phase-3 write step.
  //
  // NOTE (4872 cone over-match, #899): 4872 is NOT a leaf — 5078 "occurred
  // during period", 5080 "required occurrence during period" and 5082
  // "expected occurrence during period" all specialize it, and GEL expands a
  // concrete rel UID to its subtype cone (#762). A bare `$entityRef > 4872 > *`
  // therefore ALSO matched e.g. a 5082 expected-period fact (clarity2's
  // definition-level writer emits 5082), so the for_each deprecate destroyed
  // THAT period's 1384/1281 anchor while the rewrite went only to
  // first($periods). The `$periods` source query now uses the exact-match
  // modifier `=4872` (#891), matching the write path (setOccurrencePeriod
  // writes exactly 4872) — same rationale as reanchorPoint's `=4800` below.
  // The deprecate-target queries stay bare: 1384/1281 are leaf relations.
  // (Residual, out of scope: with MULTIPLE genuine 4872 facts the
  // deprecate-all/rewrite-first asymmetry remains — unreachable via
  // setOccurrencePeriod today.)
  const REANCHOR_BEGIN_DSL = [
    'let $entityRef = $entityUid.$entityName',
    `let $pointInTimeKind = ${POINT_IN_TIME_UID}`,
    `let $timeUnitUid = ${MS_UNIT_UID}`,
    'let $timeUnitName = str(time in milliseconds)',
    'let $periods = query: $entityRef > =4872 > *',
    'let $period = first($periods)',
    'let [$oldFacts, $oldPoints] = query: $periods > 1384 > *',
    'let $oldBegin = first($oldFacts)',
    'guard: $oldBegin exists',
    'let $point = invoke: findOrCreatePoint($pointInTimeKind, valueMs=$atMs, unitUid=$timeUnitUid, unitName=$timeUnitName)',
    'for_each $oldFact, $oldPoint in $oldFacts, $oldPoints:',
    '  deprecate: $oldFact',
    '$period > 1384 > $point',
    'return:',
    '  point: $point',
  ].join('\n');

  const REANCHOR_END_DSL = [
    'let $entityRef = $entityUid.$entityName',
    `let $pointInTimeKind = ${POINT_IN_TIME_UID}`,
    `let $timeUnitUid = ${MS_UNIT_UID}`,
    'let $timeUnitName = str(time in milliseconds)',
    'let $periods = query: $entityRef > =4872 > *',
    'let $period = first($periods)',
    'let [$oldFacts, $oldPoints] = query: $periods > 1281 > *',
    'let $oldEnd = first($oldFacts)',
    'guard: $oldEnd exists',
    'let $point = invoke: findOrCreatePoint($pointInTimeKind, valueMs=$atMs, unitUid=$timeUnitUid, unitName=$timeUnitName)',
    'for_each $oldFact, $oldPoint in $oldFacts, $oldPoints:',
    '  deprecate: $oldFact',
    '$period > 1281 > $point',
    'return:',
    '  point: $point',
  ].join('\n');

  // NOTE (4800 cone over-match, post-#883 fix, #891 retrofit): GEL expands a
  // concrete rel UID to its subtype cone (#762), and 4872/4871/1785 all
  // specialize 4800 — so a bare `$entityRef > 4800 > *` ALSO matched a 4872
  // period-anchor fact, and the for_each deprecate DESTROYED the period
  // linkage on a period-anchored entity (#890). The anchor query now uses the
  // exact-match modifier `=4800` (#891): only facts using relation 4800
  // itself match, so the method guard-skips on a period-anchored entity
  // (Test 7) and a mixed-anchored entity moves only its direct point anchor
  // (Test 8). (#890 originally shipped a `?1 > 1225 > 550023` classification
  // correlation for the same effect; `=` says the intent directly.)
  const REANCHOR_POINT_DSL = [
    'let $entityRef = $entityUid.$entityName',
    `let $pointInTimeKind = ${POINT_IN_TIME_UID}`,
    `let $timeUnitUid = ${MS_UNIT_UID}`,
    'let $timeUnitName = str(time in milliseconds)',
    'let [$oldFacts, $oldPoints] = query:',
    '  $entityRef > =4800 > ?1',
    'let $oldPointFact = first($oldFacts)',
    'guard: $oldPointFact exists',
    'let $point = invoke: findOrCreatePoint($pointInTimeKind, valueMs=$atMs, unitUid=$timeUnitUid, unitName=$timeUnitName)',
    'for_each $oldFact, $oldPoint in $oldFacts, $oldPoints:',
    '  deprecate: $oldFact',
    '$entityRef > 4800 > $point',
    'return:',
    '  point: $point',
  ].join('\n');

  const AT_MS_PARAM = [
    {
      name: 'atMs',
      type: 'number',
      required: true,
      description: 'Corrected timestamp in ms epoch.',
    },
  ];
  const POINT_RETURN = [
    { key: 'point', description: 'The interned corrected point-in-time entity.' },
  ];

  const defineIfAbsent = async (
    name: string,
    dsl: string,
    description: string,
  ): Promise<void> => {
    if (!(await registry.lookup(STATE_UID, name))) {
      await authorService.defineMethod(
        name,
        STATE_UID,
        AT_MS_PARAM as any,
        dsl,
        POINT_RETURN as any,
        description,
        false, // instance → 2069 (mirror setOccurrenceBegin/End/Point)
      );
    }
  };

  beforeAll(async () => {
    pgPool = new Pool({
      host: 'localhost',
      port: 5432,
      user: 'postgres',
      password: 'password',
      database: 'postgres',
    });
    redis = new Redis({
      host: 'localhost',
      port: 6379,
      password: 'redis',
      lazyConnect: true,
    });

    try {
      await pgPool.query('SELECT 1');
    } catch (err) {
      console.warn(
        'Skipping E2E: PostgreSQL unavailable.',
        (err as Error).message,
      );
      return;
    }
    try {
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn('Skipping E2E: Redis unavailable.', (err as Error).message);
      return;
    }

    const collRows = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid IS NOT NULL AND collection_uid > 0 LIMIT 1`,
    );
    if (collRows.rows.length === 0) {
      console.warn('Skipping E2E: no collection found.');
      return;
    }
    collectionUid = Number(collRows.rows[0].collection_uid);

    try {
      const configService = new ConfigService();
      graphService = new GraphServicePg(configService);
      await graphService.execQuery('SELECT 1');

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

      const conceptStub = { deleteEntity: jest.fn() } as any;
      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        conceptStub,
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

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

      const defKindUid = await registry.resolveMethodDefKindUid();
      if (!defKindUid) {
        console.warn('Skipping E2E: Relica method definition kind not found');
        return;
      }

      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: 'passthrough',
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

      authorService = new MethodAuthorService(
        registry,
        factService,
        uidService,
        graphService,
      );

      // ----- Author the three reanchor aliases, instance (2069) on 790123 -----
      await defineIfAbsent(
        'reanchorBegin',
        REANCHOR_BEGIN_DSL,
        "Fix this occurrence/state's period BEGIN timestamp: deprecate the " +
          'current 1384 anchor fact and rewrite it to the interned corrected ' +
          'point (findOrCreatePoint). Re-intern, do not mutate the shared point.',
      );
      await defineIfAbsent(
        'reanchorEnd',
        REANCHOR_END_DSL,
        "Fix this occurrence/state's period END timestamp: deprecate the " +
          'current 1281 anchor fact and rewrite it to the interned corrected point.',
      );
      await defineIfAbsent(
        'reanchorPoint',
        REANCHOR_POINT_DSL,
        "Fix this occurrence/state's direct-point (4800) timestamp: deprecate " +
          'the current 4800 anchor fact and rewrite it to the interned corrected ' +
          'point. Adds no period lifecycle (do-not-touch 4800 semantics).',
      );

      // ----- Fixture: an occurrence kind under 193671 -----
      occurrenceKindName = uniqueName('TestReanchorKind');
      occurrenceKindUid = (await uidService.reserveEntityUID(1))[0];
      const kindClassFactUid = (await uidService.reserveFactUID(1))[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, 'occurrence', $5)`,
        [
          kindClassFactUid,
          occurrenceKindUid,
          occurrenceKindName,
          OCCURRENCE_UID,
          collectionUid,
        ],
      );
      await redis.sadd(
        `rlc:entity:${occurrenceKindUid}:facts`,
        String(kindClassFactUid),
      );
      createdFactUids.push(kindClassFactUid);
      createdEntityUids.push(occurrenceKindUid);

      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      if (occurrenceLineage.length === 0) {
        console.warn('Skipping E2E: OCCURRENCE lineage not in Redis cache.');
        return;
      }
      await cacheService.addToEntityLineageCache(occurrenceKindUid, [
        occurrenceKindUid,
        ...occurrenceLineage,
      ]);

      servicesReady = true;
    } catch (err) {
      console.warn(
        'Skipping E2E: service construction failed.',
        (err as Error).message,
      );
    }
  }, 30000);

  afterAll(async () => {
    if (pgPool && createdFactUids.length > 0) {
      try {
        await pgPool.query(
          `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
          [createdFactUids],
        );
      } catch {
        /* ignore */
      }
    }
    if (pgPool && createdEntityUids.length > 0) {
      for (const uid of createdEntityUids) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
            [uid],
          );
        } catch {
          /* ignore */
        }
        if (redis) {
          try {
            await redis.del(`rlc:entity:${uid}:subtypes`);
            await redis.del(`rlc:entity:${uid}:lineage`);
            await redis.del(`rlc:entity:${uid}:facts`);
          } catch {
            /* ignore */
          }
        }
      }
    }
    if (graphService) {
      try {
        await (graphService as any)?.pool?.end?.();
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
    ownerUid: number,
    rel: number,
  ): Promise<{ factUid: number; pointUid: number } | null> => {
    const rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [ownerUid, rel],
    );
    if (rows.length === 0) return null;
    return {
      factUid: Number(rows[0].fact_uid),
      pointUid: Number(rows[0].rh_object_uid),
    };
  };

  // resolve the occurrence's period uid (4872 rh)
  const periodOf = async (occUid: number): Promise<number> => {
    const rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4872',
      [occUid],
    );
    return Number(rows[0].rh_object_uid);
  };

  // ---------------------------------------------------------------------------
  // Test 1 — reanchorBegin repoints the period's 1384
  // ---------------------------------------------------------------------------
  it('reanchorBegin deprecates the old 1384 fact and repoints begin to the corrected point', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('Begin');
    const t1 = Date.now();
    await invoke(occUid, 'setOccurrenceBegin', { atMs: t1 });
    await seedRedisFacts(occUid);
    const periodUid = await periodOf(occUid);
    createdEntityUids.push(periodUid);
    await seedRedisFacts(periodUid);

    const before = await anchorOf(periodUid, 1384);
    expect(before).not.toBeNull();
    const oldPoint = before!.pointUid;
    createdEntityUids.push(oldPoint);

    const t2 = t1 + 3600_000;
    const res = await invoke(occUid, 'reanchorBegin', { atMs: t2 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const after = await anchorOf(periodUid, 1384);
    expect(after).not.toBeNull();
    expect(after!.pointUid).not.toBe(oldPoint); // repointed
    expect(Number(res.returnMap.point)).toBe(after!.pointUid);
    createdEntityUids.push(after!.pointUid);

    // exactly one begin fact remains (old was deprecated/deleted)
    const begins = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1384',
      [periodUid],
    );
    expect(begins).toHaveLength(1);
    // old anchor fact is gone
    const oldStill = await queryFacts('fact_uid = $1', [before!.factUid]);
    expect(oldStill).toHaveLength(0);
  }, 40000);

  // ---------------------------------------------------------------------------
  // Test 2 — reanchorEnd repoints the period's 1281
  // ---------------------------------------------------------------------------
  it('reanchorEnd deprecates the old 1281 fact and repoints end to the corrected point', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('End');
    const t1 = Date.now();
    await invoke(occUid, 'setOccurrenceBegin', { atMs: t1 });
    await seedRedisFacts(occUid);
    const periodUid = await periodOf(occUid);
    createdEntityUids.push(periodUid);
    await seedRedisFacts(periodUid);
    await invoke(occUid, 'setOccurrenceEnd', { atMs: t1 + 1000 });
    await seedRedisFacts(periodUid);

    const before = await anchorOf(periodUid, 1281);
    expect(before).not.toBeNull();
    const oldPoint = before!.pointUid;
    createdEntityUids.push(oldPoint);

    const t3 = t1 + 7200_000;
    const res = await invoke(occUid, 'reanchorEnd', { atMs: t3 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const after = await anchorOf(periodUid, 1281);
    expect(after!.pointUid).not.toBe(oldPoint);
    expect(Number(res.returnMap.point)).toBe(after!.pointUid);
    createdEntityUids.push(after!.pointUid);

    const ends = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1281',
      [periodUid],
    );
    expect(ends).toHaveLength(1);
  }, 40000);

  // ---------------------------------------------------------------------------
  // Test 3 — reanchorPoint repoints 4800, adds NO period lifecycle
  // ---------------------------------------------------------------------------
  it('reanchorPoint repoints the 4800 fact and adds no 4872/1384/1281 (do-not-touch 4800)', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('Point');
    const t1 = Date.now();
    await invoke(occUid, 'setOccurrencePoint', { atMs: t1 });
    await seedRedisFacts(occUid);

    const before = await anchorOf(occUid, 4800);
    expect(before).not.toBeNull();
    const oldPoint = before!.pointUid;
    createdEntityUids.push(oldPoint);

    const t2 = t1 + 3600_000;
    const res = await invoke(occUid, 'reanchorPoint', { atMs: t2 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    const after = await anchorOf(occUid, 4800);
    expect(after!.pointUid).not.toBe(oldPoint);
    expect(Number(res.returnMap.point)).toBe(after!.pointUid);
    createdEntityUids.push(after!.pointUid);

    // exactly one 4800 fact; NO period lifecycle introduced
    const points = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4800',
      [occUid],
    );
    expect(points).toHaveLength(1);
    const periodFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid IN (4872, 1384, 1281)',
      [occUid],
    );
    expect(periodFacts).toHaveLength(0);
  }, 40000);

  // ---------------------------------------------------------------------------
  // Test 4 — THE CRUX: interning-safety. Two entities on ONE interned point;
  // reanchor one, the other is not dragged.
  // ---------------------------------------------------------------------------
  it('reanchoring one entity does NOT drag a sibling co-anchored to the same interned point', async () => {
    if (!servicesReady) return;
    const occA = await createOccurrence('SharedA');
    const occB = await createOccurrence('SharedB');

    // Intern ONE point P at time T via findOrCreatePoint (dispatched on 550023).
    const t = Date.now();
    const pRes: any = await runtime.invoke(
      POINT_IN_TIME_UID,
      'findOrCreatePoint',
      { valueMs: t, unitUid: MS_UNIT_UID, unitName: 'time in milliseconds' },
      [collectionUid],
      collectionUid,
    );
    const pRaw = unwrap(pRes);
    createdFactUids.push(...(pRaw.createdFacts ?? []));
    const sharedPoint = Number(pRaw.returnMap.point ?? pRaw.returnMap);
    createdEntityUids.push(sharedPoint);

    // Manually anchor BOTH A and B to the SAME interned point P (4800).
    for (const occUid of [occA, occB]) {
      const fu = (await uidService.reserveFactUID(1))[0];
      await pgPool.query(
        `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
         VALUES ($1, $2, $3, 4800, 'is located in time at', $4, 'point', $5)`,
        [fu, occUid, uniqueName('occ'), sharedPoint, collectionUid],
      );
      createdFactUids.push(fu);
      await redis.sadd(`rlc:entity:${occUid}:facts`, String(fu));
      await redis.sadd(`rlc:entity:${sharedPoint}:facts`, String(fu));
    }

    const bBefore = await anchorOf(occB, 4800);
    expect(bBefore!.pointUid).toBe(sharedPoint);

    // Reanchor ONLY A to a different time.
    const t2 = t + 3600_000;
    await invoke(occA, 'reanchorPoint', { atMs: t2 });

    // A moved off the shared point…
    const aAfter = await anchorOf(occA, 4800);
    expect(aAfter!.pointUid).not.toBe(sharedPoint);
    createdEntityUids.push(aAfter!.pointUid);

    // …and B is COMPLETELY UNTOUCHED (same fact_uid, same point).
    const bAfter = await anchorOf(occB, 4800);
    expect(bAfter!.pointUid).toBe(sharedPoint);
    expect(bAfter!.factUid).toBe(bBefore!.factUid);
    // the shared point still exists (not mutated/deleted)
    const pointStill = await findClassificationFactByEntity(sharedPoint);
    expect(pointStill).not.toBeNull();
    expect(Number(pointStill.rh_object_uid)).toBe(POINT_IN_TIME_UID);
  }, 45000);

  // ---------------------------------------------------------------------------
  // Test 5 — semantic idempotency: reanchor to the CURRENT time leaves exactly
  // one anchor to the SAME interned point (findOrCreatePoint reuse).
  // ---------------------------------------------------------------------------
  it('reanchorPoint to the current time is a semantic no-op (one anchor, same interned point)', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('Idem');

    // Establish an interned anchor at T (via findOrCreatePoint + manual 4800).
    const t = Date.now();
    const pRes: any = await runtime.invoke(
      POINT_IN_TIME_UID,
      'findOrCreatePoint',
      { valueMs: t, unitUid: MS_UNIT_UID, unitName: 'time in milliseconds' },
      [collectionUid],
      collectionUid,
    );
    const pRaw = unwrap(pRes);
    createdFactUids.push(...(pRaw.createdFacts ?? []));
    const point = Number(pRaw.returnMap.point ?? pRaw.returnMap);
    createdEntityUids.push(point);

    const fu = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 4800, 'is located in time at', $4, 'point', $5)`,
      [fu, occUid, uniqueName('occ'), point, collectionUid],
    );
    createdFactUids.push(fu);
    await redis.sadd(`rlc:entity:${occUid}:facts`, String(fu));

    // Reanchor to the SAME time → findOrCreatePoint returns the same point.
    await invoke(occUid, 'reanchorPoint', { atMs: t });

    const after = await anchorOf(occUid, 4800);
    expect(after!.pointUid).toBe(point); // same interned point
    const points = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4800',
      [occUid],
    );
    expect(points).toHaveLength(1); // exactly one active anchor
  }, 40000);

  // ---------------------------------------------------------------------------
  // Test 6 — guard-skip when there is no matching anchor (strict, mirror
  // setOccurrenceEnd).
  // ---------------------------------------------------------------------------
  it('guard-skips (0 facts) when the entity has no matching anchor', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('NoAnchor');
    // no 4800, no period
    const rPoint = await invoke(occUid, 'reanchorPoint', { atMs: Date.now() });
    expect(rPoint.createdFacts ?? []).toHaveLength(0);
    const rBegin = await invoke(occUid, 'reanchorBegin', { atMs: Date.now() });
    expect(rBegin.createdFacts ?? []).toHaveLength(0);
  }, 40000);

  // ---------------------------------------------------------------------------
  // Test 7 — 4800 cone over-match regression: reanchorPoint on a PERIOD-anchored
  // entity must guard-skip (a 4872 fact must NOT match via the 4800 subtype
  // cone) and must leave the period linkage untouched.
  // ---------------------------------------------------------------------------
  it('reanchorPoint on a period-anchored entity guard-skips — the 4872 period linkage survives', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('PeriodSafe');
    const t1 = Date.now();
    await invoke(occUid, 'setOccurrenceBegin', { atMs: t1 });
    await seedRedisFacts(occUid);
    const periodUid = await periodOf(occUid);
    createdEntityUids.push(periodUid);
    await seedRedisFacts(periodUid);

    const periodFactBefore = await anchorOf(occUid, 4872);
    expect(periodFactBefore).not.toBeNull();
    const beginBefore = await anchorOf(periodUid, 1384);
    expect(beginBefore).not.toBeNull();
    createdEntityUids.push(beginBefore!.pointUid);

    const res = await invoke(occUid, 'reanchorPoint', { atMs: t1 + 3600_000 });
    expect(res.createdFacts ?? []).toHaveLength(0); // guard-skip, not corruption

    // period linkage untouched (same fact_uid), begin anchor untouched
    const periodFactAfter = await anchorOf(occUid, 4872);
    expect(periodFactAfter).not.toBeNull();
    expect(periodFactAfter!.factUid).toBe(periodFactBefore!.factUid);
    const beginAfter = await anchorOf(periodUid, 1384);
    expect(beginAfter!.factUid).toBe(beginBefore!.factUid);
    // and no spurious direct 4800 anchor was written
    const points = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4800',
      [occUid],
    );
    expect(points).toHaveLength(0);
  }, 45000);

  // ---------------------------------------------------------------------------
  // Test 8 — mixed anchoring: an entity with BOTH a direct 4800 point anchor
  // and a 4872 period; reanchorPoint moves ONLY the 4800 anchor.
  // ---------------------------------------------------------------------------
  it('on a mixed-anchored entity reanchorPoint moves only the direct 4800 anchor; the 4872 fact survives', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('Mixed');
    const t1 = Date.now();
    await invoke(occUid, 'setOccurrenceBegin', { atMs: t1 });
    await seedRedisFacts(occUid);
    const periodUid = await periodOf(occUid);
    createdEntityUids.push(periodUid);
    await seedRedisFacts(periodUid);
    await invoke(occUid, 'setOccurrencePoint', { atMs: t1 });
    await seedRedisFacts(occUid);

    const periodFactBefore = await anchorOf(occUid, 4872);
    expect(periodFactBefore).not.toBeNull();
    const pointBefore = await anchorOf(occUid, 4800);
    expect(pointBefore).not.toBeNull();
    createdEntityUids.push(pointBefore!.pointUid);
    const beginBefore = await anchorOf(periodUid, 1384);
    createdEntityUids.push(beginBefore!.pointUid);

    const res = await invoke(occUid, 'reanchorPoint', { atMs: t1 + 3600_000 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    // the direct point anchor moved…
    const pointAfter = await anchorOf(occUid, 4800);
    expect(pointAfter!.pointUid).not.toBe(pointBefore!.pointUid);
    expect(Number(res.returnMap.point)).toBe(pointAfter!.pointUid);
    createdEntityUids.push(pointAfter!.pointUid);
    const points = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 4800',
      [occUid],
    );
    expect(points).toHaveLength(1);
    // …and the period linkage is untouched (same fact_uid)
    const periodFactAfter = await anchorOf(occUid, 4872);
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
    ownerUid: number,
    periodUid: number,
  ): Promise<number> => {
    const fu = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 5082, 'is expected to occur during', $4, 'period', $5)`,
      [fu, ownerUid, uniqueName('occ'), periodUid, collectionUid],
    );
    createdFactUids.push(fu);
    await redis.sadd(`rlc:entity:${ownerUid}:facts`, String(fu));
    await redis.sadd(`rlc:entity:${periodUid}:facts`, String(fu));
    return fu;
  };

  // helper: donor occurrence with a real 4872 period carrying a 1384 begin
  // anchor (and optionally a 1281 end anchor); returns the period uid.
  const donorPeriod = async (
    prefix: string,
    beginMs: number,
    endMs?: number,
  ): Promise<number> => {
    const occUid = await createOccurrence(prefix);
    await invoke(occUid, 'setOccurrenceBegin', { atMs: beginMs });
    await seedRedisFacts(occUid);
    const periodUid = await periodOf(occUid);
    createdEntityUids.push(periodUid);
    await seedRedisFacts(periodUid);
    if (endMs !== undefined) {
      await invoke(occUid, 'setOccurrenceEnd', { atMs: endMs });
      await seedRedisFacts(periodUid);
    }
    return periodUid;
  };

  // Test 9 — mixed Begin: occ with its own 4872 period AND a 5082 fact to a
  // DIFFERENT period; reanchorBegin moves only the 4872 period's 1384.
  it('reanchorBegin on a 4872+5082 mixed entity moves only the 4872 period begin; the 5082 period begin survives', async () => {
    if (!servicesReady) return;
    // meaningfulness guard: 5082 must be in the Redis 4872 cone, or the bare
    // pre-fix query would never have over-matched and this test is vacuous
    const cone = await cacheService.allDescendantsOf(4872);
    expect(cone.map(Number)).toContain(5082);

    const occUid = await createOccurrence('MixedBegin');
    const t1 = Date.now();
    await invoke(occUid, 'setOccurrenceBegin', { atMs: t1 });
    await seedRedisFacts(occUid);
    const ownPeriod = await periodOf(occUid);
    createdEntityUids.push(ownPeriod);
    await seedRedisFacts(ownPeriod);

    const otherPeriod = await donorPeriod('DonorBegin', t1 + 1000);
    await plantExpectedPeriod(occUid, otherPeriod);

    const ownBeginBefore = await anchorOf(ownPeriod, 1384);
    expect(ownBeginBefore).not.toBeNull();
    createdEntityUids.push(ownBeginBefore!.pointUid);
    const otherBeginBefore = await anchorOf(otherPeriod, 1384);
    expect(otherBeginBefore).not.toBeNull();
    createdEntityUids.push(otherBeginBefore!.pointUid);

    const res = await invoke(occUid, 'reanchorBegin', { atMs: t1 + 3600_000 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    // own period's begin moved…
    const ownBeginAfter = await anchorOf(ownPeriod, 1384);
    expect(ownBeginAfter).not.toBeNull();
    expect(ownBeginAfter!.factUid).not.toBe(ownBeginBefore!.factUid);
    expect(Number(res.returnMap.point)).toBe(ownBeginAfter!.pointUid);
    createdEntityUids.push(ownBeginAfter!.pointUid);
    const ownBegins = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1384',
      [ownPeriod],
    );
    expect(ownBegins).toHaveLength(1);
    // …and the 5082 period's begin SURVIVES untouched (the #899 regression)
    const otherBeginAfter = await anchorOf(otherPeriod, 1384);
    expect(otherBeginAfter).not.toBeNull();
    expect(otherBeginAfter!.factUid).toBe(otherBeginBefore!.factUid);
  }, 45000);

  // Test 10 — subtype-only Begin: occ whose ONLY period linkage is 5082;
  // reanchorBegin guard-skips and touches nothing.
  it('reanchorBegin on a 5082-only entity guard-skips — the expected period begin survives', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('SubtypeOnlyBegin');
    const t1 = Date.now();
    const otherPeriod = await donorPeriod('DonorBeginSkip', t1);
    await plantExpectedPeriod(occUid, otherPeriod);

    const beginBefore = await anchorOf(otherPeriod, 1384);
    expect(beginBefore).not.toBeNull();
    createdEntityUids.push(beginBefore!.pointUid);

    const res = await invoke(occUid, 'reanchorBegin', { atMs: t1 + 3600_000 });
    expect(res.createdFacts ?? []).toHaveLength(0); // guard-skip, not corruption

    const beginAfter = await anchorOf(otherPeriod, 1384);
    expect(beginAfter).not.toBeNull();
    expect(beginAfter!.factUid).toBe(beginBefore!.factUid);
  }, 45000);

  // Test 11 — mixed End: analog of Test 9 for the 1281 anchor.
  it('reanchorEnd on a 4872+5082 mixed entity moves only the 4872 period end; the 5082 period end survives', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('MixedEnd');
    const t1 = Date.now();
    await invoke(occUid, 'setOccurrenceBegin', { atMs: t1 });
    await seedRedisFacts(occUid);
    const ownPeriod = await periodOf(occUid);
    createdEntityUids.push(ownPeriod);
    await seedRedisFacts(ownPeriod);
    await invoke(occUid, 'setOccurrenceEnd', { atMs: t1 + 1000 });
    await seedRedisFacts(ownPeriod);

    const otherPeriod = await donorPeriod('DonorEnd', t1 + 2000, t1 + 3000);
    await plantExpectedPeriod(occUid, otherPeriod);

    const ownEndBefore = await anchorOf(ownPeriod, 1281);
    expect(ownEndBefore).not.toBeNull();
    createdEntityUids.push(ownEndBefore!.pointUid);
    const otherEndBefore = await anchorOf(otherPeriod, 1281);
    expect(otherEndBefore).not.toBeNull();
    createdEntityUids.push(otherEndBefore!.pointUid);

    const res = await invoke(occUid, 'reanchorEnd', { atMs: t1 + 7200_000 });
    expect(res.createdFacts.length).toBeGreaterThanOrEqual(1);

    // own period's end moved…
    const ownEndAfter = await anchorOf(ownPeriod, 1281);
    expect(ownEndAfter).not.toBeNull();
    expect(ownEndAfter!.factUid).not.toBe(ownEndBefore!.factUid);
    expect(Number(res.returnMap.point)).toBe(ownEndAfter!.pointUid);
    createdEntityUids.push(ownEndAfter!.pointUid);
    const ownEnds = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1281',
      [ownPeriod],
    );
    expect(ownEnds).toHaveLength(1);
    // …and the 5082 period's end SURVIVES untouched
    const otherEndAfter = await anchorOf(otherPeriod, 1281);
    expect(otherEndAfter).not.toBeNull();
    expect(otherEndAfter!.factUid).toBe(otherEndBefore!.factUid);
  }, 45000);

  // Test 12 — subtype-only End: analog of Test 10 for the 1281 anchor.
  it('reanchorEnd on a 5082-only entity guard-skips — the expected period end survives', async () => {
    if (!servicesReady) return;
    const occUid = await createOccurrence('SubtypeOnlyEnd');
    const t1 = Date.now();
    const otherPeriod = await donorPeriod('DonorEndSkip', t1, t1 + 1000);
    await plantExpectedPeriod(occUid, otherPeriod);

    const endBefore = await anchorOf(otherPeriod, 1281);
    expect(endBefore).not.toBeNull();
    createdEntityUids.push(endBefore!.pointUid);

    const res = await invoke(occUid, 'reanchorEnd', { atMs: t1 + 3600_000 });
    expect(res.createdFacts ?? []).toHaveLength(0); // guard-skip, not corruption

    const endAfter = await anchorOf(otherPeriod, 1281);
    expect(endAfter).not.toBeNull();
    expect(endAfter!.factUid).toBe(endBefore!.factUid);
  }, 45000);
});
