import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodAuthorService } from '../../method-author.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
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
 * Dual-branch same-varname composite write — #925 capability probe.
 *
 * The city/media tranche's recordWeather (#929) needs a mint-or-transition
 * shape: two mutually-exclusive `if:` blocks that each bind the SAME new ref
 * name (`$newState`) — one via `invoke: enterState` (first write), the other
 * via a destructured `invoke: transitionTo` capture (subsequent writes) —
 * with `$newState` then consumed by a top-level step after the branches
 * (here: `invoke: addQualifiedAspect` against the state, mirroring the
 * weather aspect bundle).
 *
 * Every individual mechanic has live precedent (conditional invoke inside
 * `if:` — changeInto; destructured captures — transitionTo; negated
 * current-state query — getCurrentStates), but no live method exercises two
 * complementary branches targeting one var name. This spec is the E2E proof.
 *
 * The probe method is a THROWAWAY (#925 decision): defined on a test-created
 * PO kind (not 730044) and fully deleted in afterAll.
 */
describe('dual-branch same-varname composite write — E2E probe (#925)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let conceptService: ConceptService;
  let typeDetector: TypeDetectorService;
  let interpreter: MethodInterpreterService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let uidService: UIDService;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  const STATE_UID = 790123;
  const OCCURRENCE_UID = 193671;
  const ASPECT_UID = 790229;
  const HAS_STATE_REL = 5448;
  const SUCCESSOR_STATE_REL = 1199;
  const IS_CAUSE_OF_END_OF_REL = 4672;
  const HAS_ASPECT_REL = 1727;

  const METHOD_NAME = 'probeMintOrTransition';

  // The shape under test: both `if:` branches bind $newState; the
  // addQualifiedAspect invoke and the return block consume it afterward.
  const PROBE_DSL = [
    'let $selfRef = $entityUid.$entityName',
    'let $currentStates = query:',
    '  $selfRef > 5448 > ?1',
    '  !? > 4672 > ?1',
    'let $currentState = first($currentStates)',
    'if: $currentState not_exists',
    '  let $newState = invoke: enterState($selfRef, stateKindUid=$stateKindUid)',
    'if: $currentState exists',
    '  let { toState: $newState, viaOccurrence: $viaOcc } = invoke: transitionTo($selfRef, toStateKindUid=$stateKindUid, viaOccurrenceKindUid=$occurrenceKindUid)',
    'let $aspect = invoke: addQualifiedAspect($newState, aspectKindUid=$aspectKindUid, qualificationUid=$qualificationUid)',
    'return:',
    '  newState: $newState',
    '  aspect: $aspect',
  ].join('\n');

  const PROBE_PARAMS = [
    { name: 'stateKindUid', type: 'uid', required: true },
    { name: 'occurrenceKindUid', type: 'uid', required: true },
    { name: 'aspectKindUid', type: 'uid', required: true },
    { name: 'qualificationUid', type: 'uid', required: true },
  ];

  const PROBE_RETURNS = [
    { key: 'newState', description: 'The minted or transitioned-to state.' },
    { key: 'aspect', description: 'Qualified aspect created against the new state.' },
  ];

  let collectionUid: number;
  let poKindUid: number;
  let stateKindUid: number;
  let occurrenceKindUid: number;
  let aspectKindUid: number;
  let qualificationUid: number;
  let poUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_dualBranch_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const insertFact = async (
    lhUid: number,
    lhName: string,
    relUid: number,
    relName: string,
    rhUid: number,
    rhName: string,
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

  const createKind = async (
    name: string,
    supertypeUid: number,
    supertypeName: string,
  ): Promise<number> => {
    const kindUid = (await uidService.reserveEntityUID(1))[0];
    await insertFact(kindUid, name, 1146, 'is a specialization of', supertypeUid, supertypeName);
    createdEntityUids.push(kindUid);
    return kindUid;
  };

  const createIndividual = async (
    kindUid: number,
    kindName: string,
    name: string,
  ): Promise<number> => {
    const entityUid = (await uidService.reserveEntityUID(1))[0];
    await insertFact(entityUid, name, 1225, 'is classified as a', kindUid, kindName);
    createdEntityUids.push(entityUid);
    return entityUid;
  };

  /** Invoke a method via the runtime, tracking created facts for cleanup. */
  const invokeTracked = async (
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
  ): Promise<any> => {
    const result: any = await runtime.invoke(entityUid, methodName, params, [
      collectionUid,
    ]);
    const raw = unwrap(result);
    if (Array.isArray(raw?.createdFacts)) {
      createdFactUids.push(...raw.createdFacts);
    }
    for (const value of Object.values(raw?.returnMap ?? {})) {
      if (typeof value === 'number') createdEntityUids.push(value);
    }
    return raw;
  };

  const factRows = async (relUid: number, lhUid?: number, rhUid?: number) => {
    const conditions = ['rel_type_uid = $1'];
    const params: number[] = [relUid];
    if (lhUid !== undefined) {
      params.push(lhUid);
      conditions.push(`lh_object_uid = $${params.length}`);
    }
    if (rhUid !== undefined) {
      params.push(rhUid);
      conditions.push(`rh_object_uid = $${params.length}`);
    }
    const res = await pgPool.query(
      `SELECT * FROM facts WHERE ${conditions.join(' AND ')}`,
      params,
    );
    return res.rows;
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
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      conceptService = new ConceptService(graphService, cacheService, gellishBaseService);
      typeDetector = new TypeDetectorService(graphService, cacheService);
      const converter = new GellishToSQLConverter({} as any);
      const processor = new QueryResultProcessor();
      const queryService = new QueryService(graphService, gellishBaseService, converter, processor);
      interpreter = new MethodInterpreterService(queryService);
      registry = new MethodRegistry(graphService);
      authorService = new MethodAuthorService(registry, factService, uidService, graphService);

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

      // Provision throwaway kinds
      poKindUid = await createKind(uniqueName('TestPOKind'), PHYSICAL_OBJECT_UID, 'physical object');
      stateKindUid = await createKind(uniqueName('TestStateKind'), STATE_UID, 'state');
      occurrenceKindUid = await createKind(uniqueName('TestOccKind'), OCCURRENCE_UID, 'occurrence');
      aspectKindUid = await createKind(uniqueName('TestAspectKind'), ASPECT_UID, 'aspect');
      qualificationUid = await createIndividual(
        aspectKindUid,
        'test aspect kind',
        uniqueName('TestQualification'),
      );

      // Populate lineage caches — method dispatch walks the supertype chain
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const stateLineage = await cacheService.lineageOf(STATE_UID);
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      const aspectLineage = await cacheService.lineageOf(ASPECT_UID);
      if (
        poLineage.length === 0 ||
        stateLineage.length === 0 ||
        occurrenceLineage.length === 0 ||
        aspectLineage.length === 0
      ) {
        console.warn('Skipping E2E: root lineage(s) not in Redis cache.');
        return;
      }
      await cacheService.addToEntityLineageCache(poKindUid, [poKindUid, ...poLineage]);
      await cacheService.addToEntityLineageCache(stateKindUid, [stateKindUid, ...stateLineage]);
      await cacheService.addToEntityLineageCache(occurrenceKindUid, [occurrenceKindUid, ...occurrenceLineage]);
      await cacheService.addToEntityLineageCache(aspectKindUid, [aspectKindUid, ...aspectLineage]);

      // Define the throwaway probe method on the TEST PO kind (not 730044)
      const defined = await authorService.defineMethod(
        METHOD_NAME,
        poKindUid,
        PROBE_PARAMS,
        PROBE_DSL,
        PROBE_RETURNS,
        '#925 probe: mint-or-transition dual-branch same-varname composite write. THROWAWAY.',
      );
      expect(defined.methodEntityUid).toBeGreaterThan(0);
      createdEntityUids.push(defined.methodEntityUid);

      // One PO individual shared by the sequential first/second write tests
      poUid = await createIndividual(poKindUid, 'physical object', uniqueName('ProbePO'));

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', (err as Error).message);
    }
  }, 20000);

  afterAll(async () => {
    // THROWAWAY probe: everything created here — including the method
    // definition itself — is removed.
    if (pgPool) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch { /* ignore */ }
      }
      if (createdEntityUids.length > 0) {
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
  }, 20000);

  it('is defined on the test kind and resolvable via registry.lookup', async () => {
    if (!servicesReady) return;

    const def = await registry.lookup(poKindUid, METHOD_NAME);
    expect(def).toBeDefined();
    expect(def!.name).toBe(METHOD_NAME);
  });

  let firstStateUid: number;

  it('first write takes the MINT branch — enterState binding is visible to the post-branch aspect invoke', async () => {
    if (!servicesReady) return;

    const raw = await invokeTracked(poUid, METHOD_NAME, {
      stateKindUid,
      occurrenceKindUid,
      aspectKindUid,
      qualificationUid,
    });

    const newState = raw.returnMap?.newState;
    const aspect = raw.returnMap?.aspect;
    expect(typeof newState).toBe('number');
    expect(typeof aspect).toBe('number');
    firstStateUid = newState;

    // Mint branch ran: PO occupies the new state, and nothing has ended it
    expect(await factRows(HAS_STATE_REL, poUid, newState)).toHaveLength(1);
    expect(await factRows(IS_CAUSE_OF_END_OF_REL, undefined, newState)).toHaveLength(0);
    // No transition machinery on a first write
    expect(await factRows(SUCCESSOR_STATE_REL, undefined, newState)).toHaveLength(0);

    // THE probe assertion: $newState (bound inside the mint `if:` block) was
    // consumed by the top-level addQualifiedAspect invoke after the branch.
    expect(await factRows(HAS_ASPECT_REL, newState, aspect)).toHaveLength(1);
  }, 30000);

  it('second write takes the TRANSITION branch — destructured binding is visible to the post-branch aspect invoke', async () => {
    if (!servicesReady) return;
    expect(typeof firstStateUid).toBe('number');

    const raw = await invokeTracked(poUid, METHOD_NAME, {
      stateKindUid,
      occurrenceKindUid,
      aspectKindUid,
      qualificationUid,
    });

    const newState = raw.returnMap?.newState;
    const aspect = raw.returnMap?.aspect;
    expect(typeof newState).toBe('number');
    expect(typeof aspect).toBe('number');
    expect(newState).not.toBe(firstStateUid);

    // Transition branch ran: 1199 succession + 4672 end-cause against state 1
    expect(await factRows(SUCCESSOR_STATE_REL, firstStateUid, newState)).toHaveLength(1);
    expect((await factRows(IS_CAUSE_OF_END_OF_REL, undefined, firstStateUid)).length).toBeGreaterThanOrEqual(1);
    // New state is occupied and open
    expect(await factRows(HAS_STATE_REL, poUid, newState)).toHaveLength(1);
    expect(await factRows(IS_CAUSE_OF_END_OF_REL, undefined, newState)).toHaveLength(0);

    // THE probe assertion, transition side: $newState from the destructured
    // capture inside the second `if:` block reached the top-level invoke.
    expect(await factRows(HAS_ASPECT_REL, newState, aspect)).toHaveLength(1);
    // And the aspect went on the NEW state, not the ended one
    expect(await factRows(HAS_ASPECT_REL, firstStateUid, aspect)).toHaveLength(0);
  }, 30000);

  it('absence-of-fact query inside the method saw exactly one current state on the second write', async () => {
    if (!servicesReady) return;

    // Mirror the method's own negated query directly against the DB: after
    // two writes, exactly one 5448 target of the PO has no 4672 against it.
    const res = await pgPool.query(
      `SELECT f.rh_object_uid FROM facts f
       WHERE f.lh_object_uid = $1 AND f.rel_type_uid = $2
         AND NOT EXISTS (
           SELECT 1 FROM facts e
           WHERE e.rel_type_uid = $3 AND e.rh_object_uid = f.rh_object_uid
         )`,
      [poUid, HAS_STATE_REL, IS_CAUSE_OF_END_OF_REL],
    );
    expect(res.rows).toHaveLength(1);
    expect(Number(res.rows[0].rh_object_uid)).not.toBe(firstStateUid);
  }, 30000);
});
