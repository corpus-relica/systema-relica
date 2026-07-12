import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { MethodRegistry } from '../../method-registry';
import { MethodRuntimeService } from '../../method-runtime.service';
import { MethodInterpreterService } from '../../dsl/method-interpreter.service';
import { MethodAuthorService } from '../../method-author.service';
import { MethodResolutionService } from '../../resolution/method-resolution.service';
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
 * Role-side readers — E2E (#871, 4th T2 child of #852)
 *
 * Three envelope readers, all invoked ON KIND entities → wired 1727 (static,
 * "the kind itself has the method"; #854 precedent), dispatched via the 1146
 * chain:
 *
 *   getRequiredRoles   on relation 2850 — the FIRST NATIVE (TS-backed) method.
 *     Surfaces #841's upward closest-first walk (unexpressible in GEL) via
 *     NATIVE_READERS → GellishBaseService.getEffectiveRequiredRoleFacts, and
 *     returns the effective 4731/4733 FACTS as fact-UID graph currency →
 *     hydrated to ResolvedFacts by the SHARED resolution layer.
 *   getPossiblePlayers on role 160170 — DSL `query: * > 4714 > $self`.
 *   getRequirers       on role 160170 — DSL, union `* > 4731 > $self` +
 *     `* > 4733 > $self` (two bindings, multi-ref return sugar).
 *
 * Currency conformance (the #871 hard constraint) is proven by feeding the
 * native method's RAW result through a REAL MethodResolutionService and
 * asserting genuine ResolvedFacts — the same resolver production wires in.
 *
 * The assert: retrofit (reclassificationValid moved to ASSERT_VALIDATORS) is
 * regression-covered by the untouched reclassify.e2e.spec.ts (#868).
 *
 * Fixture:
 *   role1, role2, lonelyRole   ⊂ 160170
 *   relR (⊂ 2850) requires role1 (4731) + role2 (4733)
 *   relRsub ⊂ relR             — inherits roles (walk case), does NOT redeclare
 *   relEmpty ⊂ 2850            — no required roles (null case)
 *   kindPlayer (⊂ 730044) can play role1 + role2 (4714)
 *
 * Methods are LEFT DEFINED afterwards (the definitions are the deliverable).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Role-side readers — E2E (#871)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let uidService: UIDService;
  let typeDetector: TypeDetectorService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let realResolution: MethodResolutionService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  const ROLE_ROOT_UID = 160170;
  const RELATION_ROOT_UID = 2850;
  const REQ_ROLE1 = 4731;
  const REQ_ROLE2 = 4733;
  const CAN_PLAY = 4714;

  let collectionUid: number;

  // Fixture
  let role1: number;
  let role2: number;
  let lonelyRole: number;
  let kindPlayer: number;
  let relR: number;
  let relRName: string;
  let relRsub: number;
  let relEmpty: number;
  let role1FactUid: number;
  let role2FactUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `rsr_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const createKind = async (
    supertypeUid: number,
    supertypeName: string,
    name: string,
  ): Promise<number> => {
    const kindUid = (await uidService.reserveEntityUID(1))[0];
    const factUid = (await uidService.reserveFactUID(1))[0];
    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, $5, $6)`,
      [factUid, kindUid, name, supertypeUid, supertypeName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${kindUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    createdEntityUids.push(kindUid);
    return kindUid;
  };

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
    await redis.sadd(`rlc:entity:${rhUid}:facts`, String(factUid));
    createdFactUids.push(factUid);
    return factUid;
  };

  const GET_POSSIBLE_PLAYERS_DSL = [
    'let $self = $entityUid.$entityName',
    `let $players = query: * > ${CAN_PLAY} > $self`,
    'return $players',
  ].join('\n');

  const GET_REQUIRERS_DSL = [
    'let $self = $entityUid.$entityName',
    `let $asRole1 = query: * > ${REQ_ROLE1} > $self`,
    `let $asRole2 = query: * > ${REQ_ROLE2} > $self`,
    'return $asRole1, $asRole2',
  ].join('\n');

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

      // Readers only — no fact mutation beyond authoring; stub validation (as
      // #854/#869/#870) rather than wiring the FactService↔Validation cycle.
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

      // Passthrough resolution for the runtime → invoke() returns the raw
      // MethodResult (returnMap of UIDs), which we assert directly and also feed
      // through the REAL resolver below to prove currency conformance.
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

      // The genuine resolver production wires in. The fact-hydration branch does
      // NOT call PullService (only the entity branch does), so a stub pull is
      // safe for the getRequiredRoles fact-currency conformance assertion.
      realResolution = new MethodResolutionService(
        { pull: jest.fn() } as any,
        typeDetector,
        cacheService,
        graphService,
      );

      authorService = new MethodAuthorService(
        registry,
        factService,
        uidService,
        graphService,
      );

      // ----- Author the three methods (idempotent), all 1727 (static) -----
      // getRequiredRoles — NATIVE, on relation 2850
      if (!(await registry.lookup(RELATION_ROOT_UID, 'getRequiredRoles'))) {
        await authorService.defineNativeMethod(
          'getRequiredRoles',
          RELATION_ROOT_UID,
          [] as any,
          'getRequiredRoles',
          [
            {
              key: 'role1',
              description: 'Effective required role-1 fact (4731)',
            },
            {
              key: 'role2',
              description: 'Effective required role-2 fact (4733)',
            },
          ] as any,
          'The effective required role-1 (4731) and role-2 (4733) facts of this ' +
            'relation kind, resolved closest-first up the specialization hierarchy.',
          true, // static → 1727 (the relation kind itself has this method)
        );
      }
      // getPossiblePlayers — DSL, on role 160170
      if (!(await registry.lookup(ROLE_ROOT_UID, 'getPossiblePlayers'))) {
        await authorService.defineMethod(
          'getPossiblePlayers',
          ROLE_ROOT_UID,
          [] as any,
          GET_POSSIBLE_PLAYERS_DSL,
          [
            {
              key: 'players',
              description: 'Kinds that can play this role (4714)',
            },
          ] as any,
          'The kinds whose members can play this role (reverse 4714).',
          true,
        );
      }
      // getRequirers — DSL, on role 160170
      if (!(await registry.lookup(ROLE_ROOT_UID, 'getRequirers'))) {
        await authorService.defineMethod(
          'getRequirers',
          ROLE_ROOT_UID,
          [] as any,
          GET_REQUIRERS_DSL,
          [
            {
              key: 'asRole1',
              description:
                'Relation kinds requiring this role as role-1 (4731)',
            },
            {
              key: 'asRole2',
              description:
                'Relation kinds requiring this role as role-2 (4733)',
            },
          ] as any,
          'The relation kinds that require this role, split by role-1 (4731) / role-2 (4733).',
          true,
        );
      }

      // ----- Fixture graph -----
      role1 = await createKind(ROLE_ROOT_UID, 'role', uniqueName('role1'));
      role2 = await createKind(ROLE_ROOT_UID, 'role', uniqueName('role2'));
      lonelyRole = await createKind(
        ROLE_ROOT_UID,
        'role',
        uniqueName('lonelyRole'),
      );
      kindPlayer = await createKind(
        PHYSICAL_OBJECT_UID,
        'physical object',
        uniqueName('kindPlayer'),
      );
      relR = await createKind(
        RELATION_ROOT_UID,
        'relation',
        uniqueName('relR'),
      );
      relRName = uniqueName('relR');
      relRsub = await createKind(relR, relRName, uniqueName('relRsub'));
      relEmpty = await createKind(
        RELATION_ROOT_UID,
        'relation',
        uniqueName('relEmpty'),
      );

      // relR requires role1 (role-1) + role2 (role-2)
      role1FactUid = await insertFact(
        relR,
        relRName,
        REQ_ROLE1,
        'requires role-1 as a',
        role1,
        uniqueName('role1'),
      );
      role2FactUid = await insertFact(
        relR,
        relRName,
        REQ_ROLE2,
        'requires role-2 as a',
        role2,
        uniqueName('role2'),
      );
      // kindPlayer can play both roles
      await insertFact(
        kindPlayer,
        uniqueName('kindPlayer'),
        CAN_PLAY,
        'can play role',
        role1,
        uniqueName('role1'),
      );
      await insertFact(
        kindPlayer,
        uniqueName('kindPlayer'),
        CAN_PLAY,
        'can play role',
        role2,
        uniqueName('role2'),
      );

      // Warm lineage caches (dispatch + spec-hierarchy walks)
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const roleLineage = await cacheService.lineageOf(ROLE_ROOT_UID);
      const relLineage = await cacheService.lineageOf(RELATION_ROOT_UID);
      if (
        poLineage.length === 0 ||
        roleLineage.length === 0 ||
        relLineage.length === 0
      ) {
        console.warn('Skipping E2E: base lineage caches not populated.');
        return;
      }
      await cacheService.addToEntityLineageCache(role1, [
        role1,
        ...roleLineage,
      ]);
      await cacheService.addToEntityLineageCache(role2, [
        role2,
        ...roleLineage,
      ]);
      await cacheService.addToEntityLineageCache(lonelyRole, [
        lonelyRole,
        ...roleLineage,
      ]);
      await cacheService.addToEntityLineageCache(kindPlayer, [
        kindPlayer,
        ...poLineage,
      ]);
      await cacheService.addToEntityLineageCache(relR, [relR, ...relLineage]);
      await cacheService.addToEntityLineageCache(relRsub, [
        relRsub,
        relR,
        ...relLineage,
      ]);
      await cacheService.addToEntityLineageCache(relEmpty, [
        relEmpty,
        ...relLineage,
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
      }
      if (redis) {
        for (const uid of createdEntityUids) {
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
      null,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  // ---- getPossiblePlayers ----

  it('getPossiblePlayers returns the player kinds under the stable `players` key', async () => {
    if (!servicesReady) return;
    const result = await invoke(role1, 'getPossiblePlayers');
    const players = result.returnMap?.players ?? [];
    expect(players).toContain(kindPlayer);
  }, 20000);

  it('getPossiblePlayers on a role with no players is empty', async () => {
    if (!servicesReady) return;
    const result = await invoke(lonelyRole, 'getPossiblePlayers');
    const players = result.returnMap?.players;
    expect(players === undefined || players.length === 0).toBe(true);
  }, 20000);

  // ---- getRequirers ----

  it('getRequirers splits requiring relation kinds by 4731 / 4733', async () => {
    if (!servicesReady) return;

    // role1 is required as role-1 (4731) by relR → asRole1 = [relR], asRole2 empty
    const r1 = await invoke(role1, 'getRequirers');
    expect(r1.returnMap?.asRole1 ?? []).toContain(relR);
    expect((r1.returnMap?.asRole2 ?? []).length).toBe(0);

    // role2 is required as role-2 (4733) by relR → asRole2 = [relR], asRole1 empty
    const r2 = await invoke(role2, 'getRequirers');
    expect((r2.returnMap?.asRole1 ?? []).length).toBe(0);
    expect(r2.returnMap?.asRole2 ?? []).toContain(relR);
  }, 20000);

  it('getRequirers on a role required by nothing is empty', async () => {
    if (!servicesReady) return;
    const result = await invoke(lonelyRole, 'getRequirers');
    expect((result.returnMap?.asRole1 ?? []).length).toBe(0);
    expect((result.returnMap?.asRole2 ?? []).length).toBe(0);
  }, 20000);

  // ---- getRequiredRoles (NATIVE) ----

  it('getRequiredRoles returns the effective 4731 / 4733 fact UIDs as currency', async () => {
    if (!servicesReady) return;
    const result = await invoke(relR, 'getRequiredRoles');
    expect(Number(result.returnMap?.role1)).toBe(role1FactUid);
    expect(Number(result.returnMap?.role2)).toBe(role2FactUid);
  }, 20000);

  it('getRequiredRoles output hydrates to genuine ResolvedFacts (currency conformance)', async () => {
    if (!servicesReady) return;

    // Feed the native method's RAW result through the REAL resolution layer —
    // the same one production wires in — and assert real ResolvedFacts.
    const raw = await invoke(relR, 'getRequiredRoles');
    const resolved: any = await realResolution.resolve(raw, [collectionUid]);

    expect(resolved.type).toBe('resolved');
    expect(resolved.facts).toHaveLength(2);

    const rf1 = resolved.returnMap.role1;
    expect(rf1._factUid).toBe(role1FactUid);
    expect(rf1.lh._uid).toBe(relR); // defining ancestor (== #841 definedOn)
    expect(rf1.rel._uid).toBe(REQ_ROLE1); // slot
    expect(rf1.rh._uid).toBe(role1); // role kind

    const rf2 = resolved.returnMap.role2;
    expect(rf2._factUid).toBe(role2FactUid);
    expect(rf2.lh._uid).toBe(relR);
    expect(rf2.rel._uid).toBe(REQ_ROLE2);
    expect(rf2.rh._uid).toBe(role2);
  }, 20000);

  it('getRequiredRoles inherits roles from an ancestor (closest-first walk)', async () => {
    if (!servicesReady) return;

    // relRsub ⊂ relR and does NOT redeclare — the effective facts are relR's.
    const raw = await invoke(relRsub, 'getRequiredRoles');
    expect(Number(raw.returnMap?.role1)).toBe(role1FactUid);
    expect(Number(raw.returnMap?.role2)).toBe(role2FactUid);

    const resolved: any = await realResolution.resolve(raw, [collectionUid]);
    // definedOn resolves to the ANCESTOR relR, not relRsub.
    expect(resolved.returnMap.role1.lh._uid).toBe(relR);
    expect(resolved.returnMap.role2.lh._uid).toBe(relR);
  }, 20000);

  it('getRequiredRoles climbs to root-level roles when a relation declares none of its own', async () => {
    if (!servicesReady) return;

    // 2850 "relation" itself requires role-1 "relator" (4729) and role-2
    // "related" (4824), so a relation kind (relEmpty) that declares neither
    // inherits them from the root — the closest-first walk climbs all the way up.
    const RELATOR = 4729;
    const RELATED = 4824;
    const raw = await invoke(relEmpty, 'getRequiredRoles');
    expect(raw.returnMap?.role1).toBeDefined();
    expect(raw.returnMap?.role2).toBeDefined();

    const resolved: any = await realResolution.resolve(raw, [collectionUid]);
    expect(resolved.returnMap.role1.lh._uid).toBe(RELATION_ROOT_UID); // definedOn = root
    expect(resolved.returnMap.role1.rh._uid).toBe(RELATOR);
    expect(resolved.returnMap.role2.lh._uid).toBe(RELATION_ROOT_UID);
    expect(resolved.returnMap.role2.rh._uid).toBe(RELATED);
  }, 20000);

  // ---- wiring ----

  it('wires all three methods via 1727 (static) on their mounts', async () => {
    if (!servicesReady) return;

    const check = async (kindUid: number, name: string) => {
      const rows = await pgPool.query(
        `SELECT f_wiring.rel_type_uid FROM facts f_wiring
         JOIN facts f_def ON f_def.lh_object_uid = f_wiring.rh_object_uid
         WHERE f_wiring.lh_object_uid = $1
           AND f_wiring.rel_type_uid IN (1727, 2069)
           AND f_def.rel_type_uid = 1225
           AND f_def.lh_object_name = $2`,
        [kindUid, name],
      );
      expect(rows.rows.length).toBeGreaterThan(0);
      expect(Number(rows.rows[0].rel_type_uid)).toBe(1727);
    };

    await check(RELATION_ROOT_UID, 'getRequiredRoles');
    await check(ROLE_ROOT_UID, 'getPossiblePlayers');
    await check(ROLE_ROOT_UID, 'getRequirers');
  }, 20000);
});
