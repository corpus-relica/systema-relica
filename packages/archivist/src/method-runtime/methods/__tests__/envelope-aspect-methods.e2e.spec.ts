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
 * Envelope aspect instance methods — E2E (#848)
 *
 * Five instance methods (2069-wired) dispatching on the aspect root 790229,
 * closing the T1 aspect gap of the quintessential envelope (spec §4/§9):
 *
 *   requalify(qualificationUid)         — replace the 5020 target in place
 *   setValue(valueStr, unit?, unitName?) — replace the 5025 valuation fact
 *   getPossessor()                      — reverse-1727 read
 *   getQualification()                  — current 5020 target
 *   getValue()                          — current 5025 value (+ fact for UoM)
 *
 * The definitions are authored via MethodAuthorService in beforeAll (guarded
 * by a registry lookup — defineMethod does not dedupe) and are intentionally
 * LEFT IN THE DB after the run: the seeded definitions are the target state.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const ASPECT_ROOT_UID = 790229;
const PHYSICAL_OBJECT_UID = 730044;
const ANYTHING_UID = 730000;
const QUALIFICATION_REL = 5020; // is qualified as
const VALUE_REL = 5025; // has on scale a value
const POSSESSION_REL = 1727; // has as aspect
const QUALIFICATION_OF_REL = 1726; // is a qualification of
const SCALAR_KIND_RATIONAL_2DEC = 928234;

/**
 * The five method definitions (single source of truth for this issue).
 * returnMap keys and params[].name strings are wire API — pinned by the
 * assertions below.
 */
const METHOD_SPECS: Array<{
  name: string;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}> = [
  {
    name: 'requalify',
    params: [
      {
        name: 'qualificationUid',
        type: 'number',
        required: true,
        description: 'UID of the new qualification (kind-side) that replaces the current 5020 target',
      },
    ],
    returns: [
      { key: 'qualification', description: 'The new qualification entity' },
      { key: 'aspect', description: 'The requalified aspect entity (self)' },
    ],
    description:
      'Replace this aspect\'s qualitative value in place: deprecate the existing 5020 "is qualified as" fact(s) and write a new one to the given qualification. The target must be a 1726 qualification of the aspect\'s classified kind — an invalid target guard-skips, leaving the existing value untouched (#859). Exactly one active 5020 fact remains.',
    // Validate-then-swap (#859): the correlated block query joins the aspect's
    // 1225 classification with the target's 1726 nature on ?1 — empty means
    // the target is not a qualifier of this aspect's kind, and the guard
    // aborts BEFORE the deprecate loop can destroy the good value.
    dsl: [
      'let $entityRef = $entityUid.$entityName',
      'let $qualificationRef = $qualificationUid.$qualificationName',
      'let $validTarget = query:',
      '  $entityRef > 1225 > ?1',
      `  $qualificationRef > ${QUALIFICATION_OF_REL} > ?1`,
      'guard: $validTarget exists',
      `let [$oldQualFacts, $oldQuals] = query: $entityRef > ${QUALIFICATION_REL} > *`,
      'for_each $oldQualFact, $oldQual in $oldQualFacts, $oldQuals:',
      '  deprecate: $oldQualFact',
      `$entityRef > ${QUALIFICATION_REL} > $qualificationRef`,
      'return:',
      '  qualification: $qualificationRef',
      '  aspect: $entityRef',
    ].join('\n'),
  },
  {
    name: 'setValue',
    params: [
      {
        name: 'valueStr',
        type: 'string',
        required: true,
        description: 'String representation of the new value',
      },
      {
        name: 'unit',
        type: 'number',
        required: false,
        description: 'Unit of measure UID',
      },
      {
        name: 'unitName',
        type: 'string',
        required: false,
        description: 'Unit of measure name',
      },
    ],
    returns: [
      { key: 'value', description: 'The (interned) scalar value entity' },
      { key: 'aspect', description: 'The revalued aspect entity (self)' },
    ],
    description:
      'Replace this aspect\'s quantitative value in place: deprecate the existing 5025 "has on scale a value" fact(s) and write a new one (value + UoM), interning the value entity by name under the rational scalar kind (928234). A non-numeric value guard-skips, leaving the existing value untouched (#859). Exactly one active 5025 fact remains.',
    // Validate-then-swap (#859): the numeric guard tests the RAW $valueStr
    // param and aborts BEFORE the deprecate loop when it isn't scalar-
    // coercible. The findOrNew temp UID is never persisted on skip (no fact
    // step references it), so no garbage entity is written either.
    dsl: [
      'let $entityRef = $entityUid.$entityName',
      `let $scalarKindRef = ${SCALAR_KIND_RATIONAL_2DEC}`,
      `let $value = findOrNew($valueStr, ${QUALIFICATION_OF_REL}, $scalarKindRef)`,
      'let $uomRef = $unit.$unitName?',
      `let $valueClass = query: $value > ${QUALIFICATION_OF_REL} > *`,
      `let [$oldValFacts, $oldValues] = query: $entityRef > ${VALUE_REL} > *`,
      'guard: $valueStr numeric',
      'for_each $oldValFact, $oldValue in $oldValFacts, $oldValues:',
      '  deprecate: $oldValFact',
      'if: $valueClass not_exists',
      `  $value > ${QUALIFICATION_OF_REL} > $scalarKindRef`,
      `$entityRef > ${VALUE_REL} > $value [uom=$uomRef]`,
      'return:',
      '  value: $value',
      '  aspect: $entityRef',
    ].join('\n'),
  },
  {
    name: 'getPossessor',
    params: [],
    returns: [
      { key: 'possessor', description: 'The entity this aspect belongs to (reverse 1727 read)' },
    ],
    description:
      'Read the possessor of this aspect: the entity on the LH side of the 1727 "has as aspect" fact pointing at this aspect.',
    dsl: [
      'let $entityRef = $entityUid.$entityName',
      `let $possessors = query: * > ${POSSESSION_REL} > $entityRef`,
      'let $possessorRef = first($possessors)',
      'return:',
      '  possessor: $possessorRef',
    ].join('\n'),
  },
  {
    name: 'getQualification',
    params: [],
    returns: [
      { key: 'qualification', description: 'The current 5020 qualification target of this aspect' },
    ],
    description:
      'Read this aspect\'s current qualitative value: the RH side of its 5020 "is qualified as" fact.',
    dsl: [
      'let $entityRef = $entityUid.$entityName',
      `let $qualifications = query: $entityRef > ${QUALIFICATION_REL} > *`,
      'let $qualificationRef = first($qualifications)',
      'return:',
      '  qualification: $qualificationRef',
    ].join('\n'),
  },
  {
    name: 'getValue',
    params: [],
    returns: [
      { key: 'value', description: 'The scalar value entity (its name is the value string)' },
      { key: 'valueFact', description: 'The 5025 valuation fact UID — carries uom_uid/uom_name' },
    ],
    description:
      'Read this aspect\'s current quantitative value: the value entity on the RH side of its 5025 "has on scale a value" fact, plus the fact itself (for the unit of measure).',
    dsl: [
      'let $entityRef = $entityUid.$entityName',
      `let [$valFacts, $vals] = query: $entityRef > ${VALUE_REL} > *`,
      'let $valueRef = first($vals)',
      'let $valueFactRef = first($valFacts)',
      'return:',
      '  value: $valueRef',
      '  valueFact: $valueFactRef',
    ].join('\n'),
  },
];

describe('Envelope aspect instance methods — E2E (#848)', () => {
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

  // Fixture ontology
  let widgetKindUid: number; // ⊂ 730044 physical object
  let priorityKindUid: number; // ⊂ 790229 aspect (qualified)
  let temperatureKindUid: number; // ⊂ 790229 aspect (quantified)
  let highUid: number; // qualification vocabulary of priority
  let lowUid: number;
  let unitUid: number; // UoM entity
  let unitName: string;

  // Fixture individuals
  let widgetUid: number;
  let qualifiedAspectUid: number; // priority aspect on the widget
  let quantAspectUid: number; // temperature aspect on the widget
  let initialValueStr: string;
  let newValueStr: string;

  // Tracking (methods defined here are intentionally NOT tracked for removal)
  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `env848_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  const createKind = async (
    parentKindUid: number,
    parentKindName: string,
    name: string,
  ): Promise<number> => {
    const kindUid = (await uidService.reserveEntityUID(1))[0];
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, $5, $6)`,
      [factUid, kindUid, name, parentKindUid, parentKindName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${kindUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    createdEntityUids.push(kindUid);
    return kindUid;
  };

  const createFact = async (
    lhUid: number, lhName: string, relUid: number, relName: string, rhUid: number, rhName: string,
  ): Promise<number> => {
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [factUid, lhUid, lhName, relUid, relName, rhUid, rhName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${lhUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    return factUid;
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

  /**
   * Define a method on the aspect root iff it doesn't exist yet (defineMethod
   * has no dedupe), or UPDATE it in place when the stored DSL differs from the
   * spec (#859): skip-if-exists silently left a stale — and, pre-#859,
   * data-destroying — definition live in an already-seeded DB.
   */
  const ensureMethod = async (spec: (typeof METHOD_SPECS)[number]): Promise<void> => {
    const existing = await registry.lookup(ASPECT_ROOT_UID, spec.name);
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
      ASPECT_ROOT_UID,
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
    if (raw?.createdFacts?.length) createdFactUids.push(...raw.createdFacts.map(Number));
    return raw;
  };

  const activeFacts = (entityUid: number, relUid: number) =>
    queryFacts('lh_object_uid = $1 AND rel_type_uid = $2', [entityUid, relUid]);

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
      console.warn('Skipping E2E: PostgreSQL unavailable.', (err as Error).message);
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

      const linearizationService = new LinearizationService(graphService, null as any);
      cacheService = new CacheService(redis, linearizationService);
      const gellishBaseService = new GellishBaseService(graphService, cacheService);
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

      const conceptService = new ConceptService(graphService, cacheService, gellishBaseService);
      const typeDetector = new TypeDetectorService(graphService, cacheService);
      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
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

      authorService = new MethodAuthorService(registry, factService, uidService, graphService);

      // The possessor-side attach methods must exist (seeded on 730044)
      const attachLookups = await Promise.all([
        registry.lookup(PHYSICAL_OBJECT_UID, 'addQualifiedAspect'),
        registry.lookup(PHYSICAL_OBJECT_UID, 'addQuantitativeAspect'),
      ]);
      if (attachLookups.some((d) => !d)) {
        console.warn('Skipping E2E: possessor-side aspect methods not found in graph.');
        return;
      }

      // ----------------------------------------------------------------
      // Define the five aspect instance methods on 790229 (idempotent).
      // Deliberately left in the DB — the definitions ARE the deliverable.
      // ----------------------------------------------------------------
      for (const spec of METHOD_SPECS) {
        await ensureMethod(spec);
      }

      // ----------------------------------------------------------------
      // Fixture ontology: a PO kind, two aspect kinds, a qualification
      // vocabulary and a UoM entity.
      // ----------------------------------------------------------------
      widgetKindUid = await createKind(PHYSICAL_OBJECT_UID, 'physical object', uniqueName('Widget'));
      priorityKindUid = await createKind(ASPECT_ROOT_UID, 'aspect', uniqueName('priority'));
      temperatureKindUid = await createKind(ASPECT_ROOT_UID, 'aspect', uniqueName('temperature'));

      // Qualification vocabulary: high/low ⊂ priority, wired via 1726
      highUid = await createKind(priorityKindUid, uniqueName('priority'), uniqueName('high'));
      lowUid = await createKind(priorityKindUid, uniqueName('priority'), uniqueName('low'));
      await createFact(highUid, uniqueName('high'), QUALIFICATION_OF_REL, 'is a qualification of', priorityKindUid, uniqueName('priority'));
      await createFact(lowUid, uniqueName('low'), QUALIFICATION_OF_REL, 'is a qualification of', priorityKindUid, uniqueName('priority'));

      // UoM entity (only stamped into uom_uid/uom_name — lineage irrelevant)
      unitName = uniqueName('degreeC');
      unitUid = await createKind(ANYTHING_UID, 'anything', unitName);

      // ----------------------------------------------------------------
      // Warm lineage caches for every dynamically created kind — method
      // dispatch walks the supertype chain via the cache (#784 lesson).
      // ----------------------------------------------------------------
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const aspectLineage = await cacheService.lineageOf(ASPECT_ROOT_UID);
      if (poLineage.length === 0 || aspectLineage.length === 0) {
        console.warn('Skipping E2E: root lineage caches not populated.');
        return;
      }
      await cacheService.addToEntityLineageCache(widgetKindUid, [widgetKindUid, ...poLineage]);
      for (const uid of [priorityKindUid, temperatureKindUid]) {
        await cacheService.addToEntityLineageCache(uid, [uid, ...aspectLineage]);
      }
      for (const uid of [highUid, lowUid]) {
        await cacheService.addToEntityLineageCache(uid, [uid, priorityKindUid, ...aspectLineage]);
      }

      // ----------------------------------------------------------------
      // Fixture individuals: a widget with one qualified and one
      // quantified aspect, attached via the possessor-side methods.
      // ----------------------------------------------------------------
      widgetUid = await createIndividual(widgetKindUid, uniqueName('Widget'), uniqueName('TheWidget'));

      const qualResult = await invokeOn(widgetUid, 'addQualifiedAspect', {
        aspectKindUid: priorityKindUid,
        qualificationUid: highUid,
      });
      qualifiedAspectUid = Number(qualResult.returnMap?.aspect);
      if (!qualifiedAspectUid) {
        console.warn('Skipping E2E: addQualifiedAspect returned no aspect.');
        return;
      }
      createdEntityUids.push(qualifiedAspectUid);

      // Unique value strings so findOrNew interning never touches
      // pre-existing shared value entities (cleanup safety).
      initialValueStr = `${Date.now()}.10`;
      newValueStr = `${Date.now()}.55`;

      const quantResult = await invokeOn(widgetUid, 'addQuantitativeAspect', {
        aspectKindUid: temperatureKindUid,
        valueStr: initialValueStr,
        scalarKind: SCALAR_KIND_RATIONAL_2DEC,
        unit: unitUid,
        unitName,
      });
      quantAspectUid = Number(quantResult.returnMap?.aspect);
      if (!quantAspectUid) {
        console.warn('Skipping E2E: addQuantitativeAspect returned no aspect.');
        return;
      }
      createdEntityUids.push(quantAspectUid);

      // Track the initial (freshly interned) value entity for cleanup
      const initialValFacts = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [quantAspectUid, VALUE_REL],
      );
      if (initialValFacts.length === 1) {
        createdEntityUids.push(Number(initialValFacts[0].rh_object_uid));
      }

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 60000);

  afterAll(async () => {
    if (pgPool) {
      // Tracked facts first (covers method-created facts on shared entities)
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch { /* ignore */ }
      }
      // Then anything still hanging off fixture entities
      for (const uid of createdEntityUids) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
            [uid],
          );
        } catch { /* ignore */ }
        if (redis) {
          try {
            await redis.del(`rlc:entity:${uid}:subtypes`);
            await redis.del(`rlc:entity:${uid}:lineage`);
            await redis.del(`rlc:entity:${uid}:facts`);
          } catch { /* ignore */ }
        }
      }
    }
    if (graphService) {
      try { await (graphService as any)?.pool?.end?.(); } catch { /* ignore */ }
    }
    if (redis) {
      try { redis.disconnect(); } catch { /* ignore */ }
    }
    if (pgPool) {
      try { await pgPool.end(); } catch { /* ignore */ }
    }
  }, 30000);

  // =====================================================================
  // Dispatch: aspect individual → its (dynamic) kind → 790229
  // =====================================================================

  it('dispatches on an aspect individual via the nearest-root lineage walk', async () => {
    if (!servicesReady) return;

    // getPossessor is wired on 790229 only; the aspect individual is
    // classified under a dynamically created kind ⊂ 790229.
    const raw = await invokeOn(qualifiedAspectUid, 'getPossessor');
    expect(raw.returnMap).toBeDefined();
    expect(Number(raw.returnMap.possessor)).toBe(widgetUid);
  }, 30000);

  it('lists the five methods for an aspect individual (inherited from 790229)', async () => {
    if (!servicesReady) return;

    const methods = await runtime.listMethods(qualifiedAspectUid, [collectionUid]);
    const names = methods.map((m: any) => m.name);
    for (const spec of METHOD_SPECS) {
      expect(names).toContain(spec.name);
    }
  }, 30000);

  // =====================================================================
  // Readers
  // =====================================================================

  it('getQualification returns the current 5020 target', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(qualifiedAspectUid, 'getQualification');
    expect(Number(raw.returnMap?.qualification)).toBe(highUid);
  }, 30000);

  it('getValue returns the value entity and the 5025 fact (value + UoM)', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(quantAspectUid, 'getValue');
    expect(raw.returnMap).toBeDefined();

    const valueUid = Number(raw.returnMap.value);
    const valueFactUid = Number(raw.returnMap.valueFact);
    expect(valueUid).toBeGreaterThan(0);
    expect(valueFactUid).toBeGreaterThan(0);

    // The value entity's name is the value string
    const valueClassFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [valueUid, QUALIFICATION_OF_REL],
    );
    expect(valueClassFacts.length).toBe(1);
    expect(valueClassFacts[0].lh_object_name).toBe(initialValueStr);
    expect(Number(valueClassFacts[0].rh_object_uid)).toBe(SCALAR_KIND_RATIONAL_2DEC);

    // The returned fact is the 5025 valuation fact and carries the UoM
    const factRows = await queryFacts('fact_uid = $1', [valueFactUid]);
    expect(factRows.length).toBe(1);
    expect(Number(factRows[0].lh_object_uid)).toBe(quantAspectUid);
    expect(Number(factRows[0].rel_type_uid)).toBe(VALUE_REL);
    expect(Number(factRows[0].rh_object_uid)).toBe(valueUid);
    expect(Number(factRows[0].uom_uid)).toBe(unitUid);
    expect(factRows[0].uom_name).toBe(unitName);
  }, 30000);

  it('getPossessor works for the quantified aspect too', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(quantAspectUid, 'getPossessor');
    expect(Number(raw.returnMap?.possessor)).toBe(widgetUid);
  }, 30000);

  it('getQualification on an unqualified aspect returns no qualification key', async () => {
    if (!servicesReady) return;

    // The quantitative aspect has no 5020 fact
    const raw = await invokeOn(quantAspectUid, 'getQualification');
    expect(raw.returnMap?.qualification).toBeUndefined();
  }, 30000);

  // =====================================================================
  // requalify — in-place 5020 replacement
  // =====================================================================

  it('requalify replaces the 5020 target in place, leaving exactly one active fact', async () => {
    if (!servicesReady) return;

    const before = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(before.length).toBe(1);
    const oldFactUid = Number(before[0].fact_uid);
    expect(Number(before[0].rh_object_uid)).toBe(highUid);

    const raw = await invokeOn(qualifiedAspectUid, 'requalify', {
      qualificationUid: lowUid,
    });

    // Old fact deprecated, one new fact written
    expect(raw.deletedFacts).toContain(oldFactUid);
    expect(raw.createdFacts.length).toBe(1);
    expect(Number(raw.returnMap?.qualification)).toBe(lowUid);
    expect(Number(raw.returnMap?.aspect)).toBe(qualifiedAspectUid);

    // Exactly one active 5020 fact remains, pointing at the new target
    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].rh_object_uid)).toBe(lowUid);
    expect(Number(after[0].fact_uid)).not.toBe(oldFactUid);

    // The aspect entity itself is untouched (no delete-recreate)
    const classFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = 1225',
      [qualifiedAspectUid],
    );
    expect(classFacts.length).toBe(1);
    expect(Number(classFacts[0].rh_object_uid)).toBe(priorityKindUid);

    // Reader agrees
    const readBack = await invokeOn(qualifiedAspectUid, 'getQualification');
    expect(Number(readBack.returnMap?.qualification)).toBe(lowUid);
  }, 30000);

  it('requalify is idempotent-safe: requalifying to the same target still leaves exactly one fact', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(qualifiedAspectUid, 'requalify', {
      qualificationUid: lowUid,
    });
    expect(raw.deletedFacts.length).toBe(1);
    expect(raw.createdFacts.length).toBe(1);

    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].rh_object_uid)).toBe(lowUid);
  }, 30000);

  // =====================================================================
  // setValue — in-place 5025 replacement
  // =====================================================================

  it('setValue replaces the 5025 valuation fact (value + UoM), leaving exactly one active fact', async () => {
    if (!servicesReady) return;

    const before = await activeFacts(quantAspectUid, VALUE_REL);
    expect(before.length).toBe(1);
    const oldFactUid = Number(before[0].fact_uid);
    const oldValueUid = Number(before[0].rh_object_uid);

    const raw = await invokeOn(quantAspectUid, 'setValue', {
      valueStr: newValueStr,
      unit: unitUid,
      unitName,
    });

    expect(raw.deletedFacts).toContain(oldFactUid);
    const newValueUid = Number(raw.returnMap?.value);
    expect(newValueUid).toBeGreaterThan(0);
    expect(newValueUid).not.toBe(oldValueUid);
    expect(Number(raw.returnMap?.aspect)).toBe(quantAspectUid);
    createdEntityUids.push(newValueUid);

    // Exactly one active 5025 fact remains — new value, UoM stamped
    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].rh_object_uid)).toBe(newValueUid);
    expect(after[0].rh_object_name).toBe(newValueStr);
    expect(Number(after[0].uom_uid)).toBe(unitUid);
    expect(after[0].uom_name).toBe(unitName);

    // The new value entity is classified under the scalar kind exactly once
    const valueClass = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [newValueUid, QUALIFICATION_OF_REL],
    );
    expect(valueClass.length).toBe(1);
    expect(Number(valueClass[0].rh_object_uid)).toBe(SCALAR_KIND_RATIONAL_2DEC);

    // Reader agrees
    const readBack = await invokeOn(quantAspectUid, 'getValue');
    expect(Number(readBack.returnMap?.value)).toBe(newValueUid);
  }, 30000);

  it('setValue with the same value string interns the value entity and does not duplicate its classification', async () => {
    if (!servicesReady) return;

    const before = await activeFacts(quantAspectUid, VALUE_REL);
    expect(before.length).toBe(1);
    const valueUid = Number(before[0].rh_object_uid);

    const raw = await invokeOn(quantAspectUid, 'setValue', {
      valueStr: newValueStr,
      unit: unitUid,
      unitName,
    });

    // Interned: same value entity reused, old fact replaced by one new fact
    expect(Number(raw.returnMap?.value)).toBe(valueUid);
    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].rh_object_uid)).toBe(valueUid);

    // The not_exists guard prevents a duplicate 1726 classification fact
    const valueClass = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [valueUid, QUALIFICATION_OF_REL],
    );
    expect(valueClass.length).toBe(1);
  }, 30000);

  it('setValue without a unit writes the valuation fact with no UoM', async () => {
    if (!servicesReady) return;

    const bareValueStr = `${Date.now()}.77`;
    const raw = await invokeOn(quantAspectUid, 'setValue', {
      valueStr: bareValueStr,
    });

    const bareValueUid = Number(raw.returnMap?.value);
    expect(bareValueUid).toBeGreaterThan(0);
    createdEntityUids.push(bareValueUid);

    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(after[0].rh_object_name).toBe(bareValueStr);
    expect(after[0].uom_uid == null || Number(after[0].uom_uid) === 0).toBe(true);
  }, 30000);

  // =====================================================================
  // #859 validate-then-swap — an invalid revision must be a no-op that
  // leaves the existing value intact (no deprecate, no garbage write)
  // =====================================================================

  it('requalify to a target that is not a qualification of the aspect\'s kind guard-skips, preserving the existing value (#859)', async () => {
    if (!servicesReady) return;

    const before = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(before.length).toBe(1);
    const goodFactUid = Number(before[0].fact_uid);
    const goodTargetUid = Number(before[0].rh_object_uid);

    // widgetKindUid exists but has no 1726 "is a qualification of" fact —
    // pre-#859 this destroyed the good 5020 fact and wrote a garbage one.
    const raw = await invokeOn(qualifiedAspectUid, 'requalify', {
      qualificationUid: widgetKindUid,
    });

    expect(raw.guardSkipped).toBe(true);
    expect(raw.createdFacts).toEqual([]);
    expect(raw.deletedFacts).toEqual([]);

    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].fact_uid)).toBe(goodFactUid);
    expect(Number(after[0].rh_object_uid)).toBe(goodTargetUid);
  }, 30000);

  it('requalify to a qualifier of a DIFFERENT aspect kind guard-skips too (#859)', async () => {
    if (!servicesReady) return;

    const before = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(before.length).toBe(1);
    const goodFactUid = Number(before[0].fact_uid);

    // highUid IS a 1726 qualifier — but of priority, and the QUANTIFIED
    // aspect is classified under temperature, so the correlated join is
    // empty. Run it against the quantified aspect (which has no 5020 fact,
    // but must also not gain a garbage one).
    const raw = await invokeOn(quantAspectUid, 'requalify', {
      qualificationUid: highUid,
    });

    expect(raw.guardSkipped).toBe(true);
    expect(raw.createdFacts).toEqual([]);
    expect(raw.deletedFacts).toEqual([]);

    const quantQuals = await activeFacts(quantAspectUid, QUALIFICATION_REL);
    expect(quantQuals.length).toBe(0);

    // And the qualified aspect's good fact is untouched by the whole affair
    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].fact_uid)).toBe(goodFactUid);
  }, 30000);

  it('requalify to a still-valid target keeps working after the guard (control)', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(qualifiedAspectUid, 'requalify', {
      qualificationUid: highUid,
    });

    expect(raw.guardSkipped).toBeUndefined();
    expect(raw.createdFacts.length).toBe(1);
    expect(raw.deletedFacts.length).toBe(1);

    const after = await activeFacts(qualifiedAspectUid, QUALIFICATION_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].rh_object_uid)).toBe(highUid);
  }, 30000);

  it('setValue with a non-numeric value guard-skips, preserving the existing valuation (#859)', async () => {
    if (!servicesReady) return;

    const before = await activeFacts(quantAspectUid, VALUE_REL);
    expect(before.length).toBe(1);
    const goodFactUid = Number(before[0].fact_uid);
    const goodValueName = before[0].rh_object_name;

    // Pre-#859 this deprecated the good 5025 fact and interned a garbage
    // "not-a-number" value entity in its place.
    const raw = await invokeOn(quantAspectUid, 'setValue', {
      valueStr: 'not-a-number',
    });

    expect(raw.guardSkipped).toBe(true);
    expect(raw.createdFacts).toEqual([]);
    expect(raw.deletedFacts).toEqual([]);

    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].fact_uid)).toBe(goodFactUid);
    expect(after[0].rh_object_name).toBe(goodValueName);

    // No garbage value entity was persisted either
    const garbage = await queryFacts(
      'lh_object_name = $1 AND rel_type_uid = $2',
      ['not-a-number', QUALIFICATION_OF_REL],
    );
    expect(garbage.length).toBe(0);
  }, 30000);

  it('setValue with an empty value guard-skips too (#859)', async () => {
    if (!servicesReady) return;

    const before = await activeFacts(quantAspectUid, VALUE_REL);
    expect(before.length).toBe(1);
    const goodFactUid = Number(before[0].fact_uid);

    const raw = await invokeOn(quantAspectUid, 'setValue', { valueStr: '' });

    expect(raw.guardSkipped).toBe(true);
    expect(raw.deletedFacts).toEqual([]);

    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(Number(after[0].fact_uid)).toBe(goodFactUid);
  }, 30000);

  it('setValue with a numeric value keeps working after the guard (control)', async () => {
    if (!servicesReady) return;

    const controlValueStr = `${Date.now()}.99`;
    const raw = await invokeOn(quantAspectUid, 'setValue', {
      valueStr: controlValueStr,
    });

    expect(raw.guardSkipped).toBeUndefined();
    const controlValueUid = Number(raw.returnMap?.value);
    expect(controlValueUid).toBeGreaterThan(0);
    createdEntityUids.push(controlValueUid);

    const after = await activeFacts(quantAspectUid, VALUE_REL);
    expect(after.length).toBe(1);
    expect(after[0].rh_object_name).toBe(controlValueStr);
  }, 30000);
});
