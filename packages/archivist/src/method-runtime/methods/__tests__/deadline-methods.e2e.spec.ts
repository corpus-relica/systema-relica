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
import type { ParamDef, MethodReturnEntry } from '@relica/websocket-contracts';

/**
 * Intended-deadline methods — E2E (#1015)
 *
 * Two instance methods (2069-wired at 790123 state) writing/reading rel 4871
 * "occurrence within period" — the INTENDED bound of an occurrence, distinct
 * from its ACTUAL extent (4872, setOccurrenceBegin/End/Period). 4871 is a
 * SIBLING of 4872 under 4800, so exact-4872 readers are unaffected; both new
 * methods use the =4871 exact-match modifier so the deprecate-feeding query
 * and the reader can never cone-match a 4872 anchor (#889/#896 family).
 *
 *   setDeadline(fromMs, dueMs) → { period, duePoint }
 *     Interns period·{fromMs} with a 1281 end at dueMs (the DUE DATE is the
 *     period's end point), deprecates any existing active `self > =4871 > *`
 *     fact, writes `self > 4871 > period`. Rescheduling = replace in place
 *     (reanchorPoint pattern). guard: $dueMs gte $fromMs (#1015 gte guard) —
 *     an inverted range guard-skips BEFORE the deprecate, leaving any
 *     existing deadline untouched (validate-then-swap, #859 invariant).
 *
 *   getDeadline() → { periods, duePoints, dueValues }
 *     Array legs mirroring getPeriod's periods/endPoints/endValues so client
 *     unwrapping is uniform (operator decision, 2026-08-24). setDeadline's
 *     deprecate-then-write keeps the active 4871 count at ≤1, so each leg is
 *     a 0/1 array in practice.
 *
 * Single wiring at 790123 covers occurrence-classified entities too:
 * dispatch walks the entity kind's FULL lineage (resolveDispatchChain →
 * exact-UID MethodRegistry.lookup per ancestor) and occurrence (193671) ⊂
 * state (790123) per the settled quintessential nesting. The dual-kind test
 * below is the executable evidence for that claim.
 *
 * The definitions are authored via MethodAuthorService in beforeAll with an
 * update-if-different guard (#859 envelope pattern) and are intentionally
 * LEFT IN THE DB: running this suite IS the deploy/reconcile path.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const STATE_KIND_UID = 790123; // mount kind (state) — occurrence ⊂ state
const OCCURRENCE_KIND_UID = 193671; // getPoint's wiring mount
const ACTIVITY_KIND_UID = 193437; // library activity (the PKM task model kind)

const DEADLINE_REL = 4871; // occurrence within period (intended bound)
const PERIOD_REL = 4872; // occurrence during period (actual extent)
const PERIOD_BEGIN_REL = 1384;
const PERIOD_END_REL = 1281;
const VALUE_REL = 5025;

const buildMethodSpecs = (): Array<{
  name: string;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}> => [
  {
    name: 'setDeadline',
    params: [
      {
        name: 'fromMs',
        type: 'number',
        required: true,
        description: 'Start of the intended window (epoch ms)',
      },
      {
        name: 'dueMs',
        type: 'number',
        required: true,
        description:
          'Due timestamp (epoch ms) — the period end point IS the due date',
      },
    ],
    returns: [
      {
        key: 'period',
        description:
          'The interned deadline period [fromMs → dueMs] (4871-linked)',
      },
      {
        key: 'duePoint',
        description:
          'The interned due point-in-time entity (the period 1281 end)',
      },
    ],
    description:
      "Set this occurrence/state's intended deadline: intern the period [fromMs → dueMs] (1384 begin / 1281 end, findOrCreatePoint interning), deprecate any existing active 4871 fact, and write `self > 4871 > period` (occurrence WITHIN period — the intended bound, never the actual 4872 extent). Replace-in-place: rescheduling deprecates the prior 4871 linkage (old period entities are left, points are interned/shared). Guard-skips leaving any existing deadline untouched when dueMs < fromMs. The old-fact query is exact-matched (=4871) so the cone can never sweep a 4872 actual-extent anchor into the deprecate loop (#889/#896).",
    dsl: [
      'let $entityRef = $entityUid.$entityName',
      'let $periodInTimeKind = 2064',
      'let $pointInTimeKind = 550023',
      'let $timeUnitUid = 1000000023',
      'let $timeUnitName = str(time in milliseconds)',
      'let [$oldFacts, $oldPeriods] = query:',
      `  $entityRef > =${DEADLINE_REL} > ?1`,
      'guard: $dueMs gte $fromMs',
      'let $period = invoke: openPeriod($periodInTimeKind, beginMs=$fromMs)',
      'let $duePoint = invoke: findOrCreatePoint($pointInTimeKind, valueMs=$dueMs, unitUid=$timeUnitUid, unitName=$timeUnitName)',
      `$period > ${PERIOD_END_REL} > $duePoint`,
      'for_each $oldFact, $oldPeriod in $oldFacts, $oldPeriods:',
      '  deprecate: $oldFact',
      `$entityRef > ${DEADLINE_REL} > $period`,
      'return:',
      '  period: $period',
      '  duePoint: $duePoint',
    ].join('\n'),
  },
  {
    name: 'getDeadline',
    params: [],
    returns: [
      {
        key: 'periods',
        description:
          'Deadline period UIDs (=4871 exact; ≤1 active by setDeadline invariant)',
      },
      {
        key: 'duePoints',
        description:
          "Due point-in-time UIDs (the periods' 1281 ends) — the due date",
      },
      {
        key: 'dueValues',
        description:
          'Due value entity UIDs (5025 of the due points); Number(name) is the epoch ms',
      },
    ],
    description:
      "Read this occurrence/state's intended deadline: the 4871 period (exact-matched — never the 4872 actual extent), its 1281 due point, and the point's 5025 value. Array legs mirror getPeriod's periods/endPoints/endValues for uniform client unwrapping; setDeadline keeps the active 4871 count at ≤1.",
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $periods = query: $selfRef > =${DEADLINE_REL} > *`,
      `let $duePoints = query: $periods > ${PERIOD_END_REL} > *`,
      `let $dueValues = query: $duePoints > ${VALUE_REL} > *`,
      'return:',
      '  periods: $periods',
      '  duePoints: $duePoints',
      '  dueValues: $dueValues',
    ].join('\n'),
  },
];

/**
 * #1015 required verification → fix: getPoint's query was BARE `4800`, so GEL
 * cone expansion (4872/4871/1785 ⊂ 4800) already returned 4872 actual-extent
 * periods as "points" (latent), and 4871 deadline facts make the leak
 * immediately reachable. `=4800` exact-matches — the reanchorPoint precedent
 * (#883/#890). Reconciled update-if-different in beforeAll: running this
 * suite IS the deploy path for the fix, same as for the new methods.
 */
const GETPOINT_FIX = {
  params: [] as ParamDef[],
  returns: [
    {
      key: 'points',
      description:
        'Point-in-time entities linked via =4800 exact — the 4800 cone (4872/4871/1785) can never leak period anchors into the points (#1015)',
    },
    { key: 'values', description: 'Scale values of points via 5025' },
  ] as MethodReturnEntry[],
  description:
    "Read this occurrence/state's direct point-in-time anchors: 4800 exact-matched (=4800), so period anchors written by the 4800 subtype cone (4872 actual extent, 4871 intended deadline, 1785) are never returned as points (#1015; reanchorPoint's =4800 precedent). Values leg reads the points' 5025 scale values.",
  dsl: [
    'let $occ = $entityUid.$entityName',
    'let $points = query: $occ > =4800 > *',
    'let $values = query: $points > 5025 > *',
    'return $points, $values',
  ].join('\n'),
};

describe('Intended-deadline methods — E2E (#1015)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  let collectionUid: number;
  let activityName: string;

  // Fixture individuals
  let taskUid: number; // classified under 193437 activity (occurrence lineage)
  let stateEntityUid: number; // classified under 790123 state directly

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `dl1015_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  // Per-run ms offset keeps interned points DISJOINT from any live data so
  // cleanup can never delete a point shared with real deadlines (city-spec
  // pattern). All values keep dueMs > fromMs unless a test inverts on purpose.
  const MS_OFFSET = (Date.now() % 100000) * 1000;
  const FROM1 = Date.UTC(2026, 8, 1, 9, 0, 0) + MS_OFFSET;
  const DUE1 = Date.UTC(2026, 8, 5, 17, 0, 0) + MS_OFFSET;
  const DUE2 = Date.UTC(2026, 8, 12, 17, 0, 0) + MS_OFFSET; // reschedule, same FROM1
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
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const entityUid = (await uidService.reserveEntityUID(1))[0];
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1225, 'is classified as a', $4, $5, $6)`,
      [factUid, entityUid, name, kindUid, kindName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${entityUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    createdEntityUids.push(entityUid);
    return entityUid;
  };

  /** Author-or-update on 790123 (update-if-different, #859 envelope pattern). */
  const ensureMethod = async (
    spec: ReturnType<typeof buildMethodSpecs>[number],
  ): Promise<void> => {
    const existing = await registry.lookup(STATE_KIND_UID, spec.name);
    if (existing) {
      if (existing.definition !== spec.dsl && existing.entityUid) {
        await authorService.updateDefinition(existing.entityUid, {
          dsl: spec.dsl,
          params: spec.params,
          returns: spec.returns,
          description: spec.description,
        });
      }
      return;
    }
    await authorService.defineMethod(
      spec.name,
      STATE_KIND_UID,
      spec.params,
      spec.dsl,
      spec.returns,
      spec.description,
      false, // instance-dispatched (2069-wired)
    );
  };

  const invokeOn = async (
    entityUid: number,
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
    const raw = unwrap(result);
    if (raw?.createdFacts?.length)
      createdFactUids.push(...raw.createdFacts.map(Number));
    return raw;
  };

  /** The active 4871 rows of an entity (exact rel match at the SQL level). */
  const deadlineFactsOf = async (uid: number): Promise<any[]> =>
    queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [uid, DEADLINE_REL]);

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

      factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        { deleteEntity: jest.fn() } as any,
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      const conceptService = new ConceptService(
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

      // Library activity kind (the PKM task model) — resolve its display name
      const actRows = await pgPool.query(
        `SELECT lh_object_name FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 1146 LIMIT 1`,
        [ACTIVITY_KIND_UID],
      );
      if (actRows.rows.length === 0) {
        console.warn(
          `Skipping E2E: library activity kind ${ACTIVITY_KIND_UID} not found.`,
        );
        return;
      }
      activityName = String(actRows.rows[0].lh_object_name);

      // The period/point primitives setDeadline composes must exist
      const primitiveLookups = await Promise.all([
        registry.lookup(2064, 'openPeriod'),
        registry.lookup(550023, 'findOrCreatePoint'),
        registry.lookup(STATE_KIND_UID, 'setOccurrencePeriod'),
      ]);
      if (primitiveLookups.some((d) => !d)) {
        console.warn(
          'Skipping E2E: period/point primitives not found in graph.',
        );
        return;
      }

      // Author the two methods on 790123 (idempotent, left in DB — the
      // definitions ARE the deliverable)
      for (const spec of buildMethodSpecs()) {
        await ensureMethod(spec);
      }

      // Reconcile the getPoint =4800 fix (update-if-different — the suite is
      // the deploy path for this DSL correction too)
      const getPointDef = await registry.lookup(
        OCCURRENCE_KIND_UID,
        'getPoint',
      );
      if (!getPointDef) {
        console.warn('Skipping E2E: getPoint not found at 193671.');
        return;
      }
      if (
        getPointDef.definition !== GETPOINT_FIX.dsl &&
        getPointDef.entityUid
      ) {
        await authorService.updateDefinition(getPointDef.entityUid, {
          dsl: GETPOINT_FIX.dsl,
          params: GETPOINT_FIX.params,
          returns: GETPOINT_FIX.returns,
          description: GETPOINT_FIX.description,
        });
      }

      // Fixtures: an activity-classified task (occurrence lineage) and a
      // state-classified individual (direct 790123 lineage)
      taskUid = await createIndividual(
        ACTIVITY_KIND_UID,
        activityName,
        uniqueName('TestTask'),
      );
      stateEntityUid = await createIndividual(
        STATE_KIND_UID,
        'state',
        uniqueName('TestState'),
      );

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 120000);

  afterAll(async () => {
    if (pgPool) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch {
          /* ignore */
        }
      }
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
      await pgPool.end();
    }
    if (redis) redis.disconnect();
  });

  const itIfReady = (name: string, fn: () => Promise<void>, timeout?: number) =>
    it(
      name,
      async () => {
        if (!servicesReady) {
          console.warn(`skipped (services not ready): ${name}`);
          return;
        }
        await fn();
      },
      timeout ?? 30000,
    );

  // ==================================================================
  // Authoring / registry
  // ==================================================================

  itIfReady('authors both methods on 790123, exactly once each', async () => {
    for (const spec of buildMethodSpecs()) {
      const def = await registry.lookup(STATE_KIND_UID, spec.name);
      expect(def).toBeTruthy();
      expect(def!.definition).toBe(spec.dsl);
      const rows = await queryFacts(
        `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
        [spec.name],
      );
      expect(rows.length).toBe(1);
    }
  });

  itIfReady(
    'ensureMethod is idempotent (re-run authors nothing new)',
    async () => {
      for (const spec of buildMethodSpecs()) {
        await ensureMethod(spec);
        const rows = await queryFacts(
          `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
          [spec.name],
        );
        expect(rows.length).toBe(1);
      }
    },
  );

  // ==================================================================
  // getDeadline — empty before any set
  // ==================================================================

  itIfReady('getDeadline is empty before any deadline is set', async () => {
    const r = await invokeOn(taskUid, 'getDeadline');
    expect(r.returnMap?.periods ?? []).toEqual([]);
    expect(r.returnMap?.duePoints ?? []).toEqual([]);
    expect(r.returnMap?.dueValues ?? []).toEqual([]);
  });

  // ==================================================================
  // setDeadline — mint + round-trip
  // ==================================================================

  let period1: number;
  let duePoint1: number;
  let beginPoint1: number;

  itIfReady(
    'setDeadline mints the deadline period [fromMs → dueMs] and getDeadline round-trips it',
    async () => {
      const r = await invokeOn(taskUid, 'setDeadline', {
        fromMs: FROM1,
        dueMs: DUE1,
      });
      expect(r.guardSkipped).toBeUndefined();
      period1 = Number(r.returnMap?.period);
      duePoint1 = Number(r.returnMap?.duePoint);
      expect(period1).toBeGreaterThan(0);
      expect(duePoint1).toBeGreaterThan(0);
      createdEntityUids.push(period1, duePoint1);

      // exactly one 4871 fact, pointing at the returned period
      const anchors = await deadlineFactsOf(taskUid);
      expect(anchors.length).toBe(1);
      expect(Number(anchors[0].rh_object_uid)).toBe(period1);
      expect(String(anchors[0].rh_object_name)).toBe(`period·${FROM1}`);

      // NO 4872 actual-extent fact was written (4871 is the intended bound)
      const actual = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [taskUid, PERIOD_REL],
      );
      expect(actual.length).toBe(0);

      // period shape: 1384 begin at fromMs, 1281 end at dueMs (the due date)
      const begin = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [period1, PERIOD_BEGIN_REL],
      );
      expect(begin.length).toBe(1);
      beginPoint1 = Number(begin[0].rh_object_uid);
      createdEntityUids.push(beginPoint1);
      const end = await queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [
        period1,
        PERIOD_END_REL,
      ]);
      expect(end.length).toBe(1);
      expect(Number(end[0].rh_object_uid)).toBe(duePoint1);

      // the due point carries a 5025 value whose entity name is the epoch ms
      const dueVal = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [duePoint1, VALUE_REL],
      );
      expect(dueVal.length).toBe(1);
      expect(Number(dueVal[0].rh_object_name)).toBe(DUE1);

      // reader round-trip (array legs)
      const g = await invokeOn(taskUid, 'getDeadline');
      expect((g.returnMap?.periods ?? []).map(Number)).toEqual([period1]);
      expect((g.returnMap?.duePoints ?? []).map(Number)).toEqual([duePoint1]);
      const valueUids = (g.returnMap?.dueValues ?? []).map(Number);
      expect(valueUids.length).toBe(1);
      expect(valueUids[0]).toBe(Number(dueVal[0].rh_object_uid));
    },
    60000,
  );

  // ==================================================================
  // Reschedule — replace in place
  // ==================================================================

  itIfReady(
    'setDeadline again deprecates the prior 4871 fact (reschedule replaces in place, points interned)',
    async () => {
      const before = await deadlineFactsOf(taskUid);
      const oldFactUid = Number(before[0].fact_uid);

      const r = await invokeOn(taskUid, 'setDeadline', {
        fromMs: FROM1,
        dueMs: DUE2,
      });
      expect(r.guardSkipped).toBeUndefined();
      const period2 = Number(r.returnMap?.period);
      const duePoint2 = Number(r.returnMap?.duePoint);
      expect(period2).toBeGreaterThan(0);
      expect(period2).not.toBe(period1);
      expect(duePoint2).not.toBe(duePoint1);
      createdEntityUids.push(period2, duePoint2);

      // exactly one ACTIVE 4871 fact; the old one is gone (hard delete today —
      // the #860 bitemporality knob lives in `deprecate:` itself)
      const anchors = await deadlineFactsOf(taskUid);
      expect(anchors.length).toBe(1);
      expect(Number(anchors[0].rh_object_uid)).toBe(period2);
      expect(Number(anchors[0].fact_uid)).not.toBe(oldFactUid);
      const oldRow = await queryFacts('fact_uid = $1', [oldFactUid]);
      expect(oldRow.length).toBe(0);

      // same fromMs → the new period begins on the SAME interned point
      const begin2 = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [period2, PERIOD_BEGIN_REL],
      );
      expect(begin2.length).toBe(1);
      expect(Number(begin2[0].rh_object_uid)).toBe(beginPoint1);

      // reader sees only the new deadline
      const g = await invokeOn(taskUid, 'getDeadline');
      expect((g.returnMap?.periods ?? []).map(Number)).toEqual([period2]);
      expect((g.returnMap?.duePoints ?? []).map(Number)).toEqual([duePoint2]);
    },
    60000,
  );

  // ==================================================================
  // Guard — inverted range skips BEFORE the deprecate
  // ==================================================================

  itIfReady(
    'setDeadline guard-skips on dueMs < fromMs, leaving the existing deadline untouched',
    async () => {
      const before = await deadlineFactsOf(taskUid);
      expect(before.length).toBe(1);
      const keptFactUid = Number(before[0].fact_uid);

      const r = await invokeOn(taskUid, 'setDeadline', {
        fromMs: DUE2,
        dueMs: FROM1,
      });
      expect(r.guardSkipped).toBe(true);
      expect(r.createdFacts ?? []).toEqual([]);

      // the existing deadline survived (guard stands BEFORE the deprecate loop —
      // validate-then-swap, #859 invariant)
      const after = await deadlineFactsOf(taskUid);
      expect(after.length).toBe(1);
      expect(Number(after[0].fact_uid)).toBe(keptFactUid);
    },
  );

  // ==================================================================
  // Non-interference — 4871 intended bound vs 4872 actual extent
  // ==================================================================

  itIfReady(
    'deadline and actual extent coexist without cross-talk (4871 ⊥ 4872 siblings)',
    async () => {
      // give the task an ACTUAL extent alongside its deadline
      const r = await invokeOn(taskUid, 'setOccurrencePeriod', {
        beginMs: OCC_BEGIN,
        endMs: OCC_END,
      });
      const occPeriod = Number(
        r.returnMap?.period ?? Object.values(r.returnMap ?? {})[0],
      );
      expect(occPeriod).toBeGreaterThan(0);
      createdEntityUids.push(occPeriod);

      const deadlineAnchors = await deadlineFactsOf(taskUid);
      expect(deadlineAnchors.length).toBe(1);
      const deadlinePeriod = Number(deadlineAnchors[0].rh_object_uid);

      // getDeadline sees ONLY the 4871 period — never the 4872 extent
      const g = await invokeOn(taskUid, 'getDeadline');
      expect((g.returnMap?.periods ?? []).map(Number)).toEqual([
        deadlinePeriod,
      ]);
      expect((g.returnMap?.periods ?? []).map(Number)).not.toContain(occPeriod);

      // getPeriod (bare 4872 leaf) sees ONLY the actual extent — never the deadline
      const p = await invokeOn(taskUid, 'getPeriod');
      const periods = (p.returnMap?.periods ?? []).map(Number);
      expect(periods).toContain(occPeriod);
      expect(periods).not.toContain(deadlinePeriod);
    },
    60000,
  );

  // ==================================================================
  // getPoint =4800 regression (#1015 required verification)
  // ==================================================================

  itIfReady(
    'getPoint (=4800 exact) returns only direct points — never 4871/4872 period anchors',
    async () => {
      // stored definition is the fixed one (reconciled in beforeAll)
      const def = await registry.lookup(OCCURRENCE_KIND_UID, 'getPoint');
      expect(def?.definition).toBe(GETPOINT_FIX.dsl);

      // the task already carries a 4871 deadline AND a 4872 extent (tests above);
      // give it a direct 4800 point too
      const POINT_MS = Date.UTC(2026, 8, 2, 12, 0, 0) + MS_OFFSET;
      const s = await invokeOn(taskUid, 'setOccurrencePoint', {
        atMs: POINT_MS,
      });
      const pointUid = Number(
        s.returnMap?.point ?? Object.values(s.returnMap ?? {})[0],
      );
      expect(pointUid).toBeGreaterThan(0);
      createdEntityUids.push(pointUid);

      const deadlineAnchors = await deadlineFactsOf(taskUid);
      const deadlinePeriod = Number(deadlineAnchors[0].rh_object_uid);
      const extents = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [taskUid, PERIOD_REL],
      );
      const extentPeriod = Number(extents[0].rh_object_uid);

      const g = await invokeOn(taskUid, 'getPoint');
      const points = (g.returnMap?.points ?? []).map(Number);
      expect(points).toEqual([pointUid]);
      expect(points).not.toContain(deadlinePeriod);
      expect(points).not.toContain(extentPeriod);
    },
    60000,
  );

  // ==================================================================
  // Dual-kind dispatch — single 790123 wiring serves both lineages
  // ==================================================================

  itIfReady(
    'single 790123 wiring dispatches on a state-classified individual too',
    async () => {
      const r = await invokeOn(stateEntityUid, 'setDeadline', {
        fromMs: FROM_B,
        dueMs: DUE_B,
      });
      expect(r.guardSkipped).toBeUndefined();
      const period = Number(r.returnMap?.period);
      const duePoint = Number(r.returnMap?.duePoint);
      expect(period).toBeGreaterThan(0);
      createdEntityUids.push(period, duePoint);

      const g = await invokeOn(stateEntityUid, 'getDeadline');
      expect((g.returnMap?.periods ?? []).map(Number)).toEqual([period]);
      expect((g.returnMap?.duePoints ?? []).map(Number)).toEqual([duePoint]);
    },
    60000,
  );
});
