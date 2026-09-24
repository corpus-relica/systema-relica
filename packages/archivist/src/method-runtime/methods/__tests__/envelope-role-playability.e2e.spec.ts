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
 * Envelope role kind-authoring — E2E (#850)
 *
 * Exercises the three 4714 ("conceptual playing of a role by an individual
 * thing") kind-authoring methods:
 *
 *   canPlayRole(roleKindUid)        — write `K > 4714 > Y` (player-kind-first),
 *                                     guard duplicates, validate Y ⊂ 160170
 *   removeRolePlayability(factUid)  — deprecate the 4714 fact
 *   getPlayableRoles()              — read `K > 4714 > *`
 *
 * All three are kind-targeted STATIC methods: wired to 730000 (anything) via
 * 1727 (the kind itself has the method) and invoked ON kind entities. Dispatch
 * for kinds walks the kind's own lineage (resolveDispatchChain, nature=KIND)
 * and MethodRegistry.lookup matches 2069 and 1727 wiring identically — this
 * spec is the end-to-end proof that the 1727 path dispatches.
 *
 * Method definitions are created in beforeAll (guarded by registry.lookup —
 * defineMethod does not dedupe) and deliberately LEFT DEFINED afterwards:
 * the live DB is the source of truth for method definitions.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('Envelope role playability methods — E2E (#850)', () => {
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

  const ANYTHING_UID = 730000; // mount point (matches getSubtypes/getSupertypes)
  const PHYSICAL_OBJECT_UID = 730044;
  const ROLE_ROOT_UID = 160170;
  const CAN_PLAY = 4714; // conceptual playing of a role by an individual thing

  let collectionUid: number;

  // Fixture kinds
  let playerKindUid: number; // fresh person-like PO kind — the invocation target
  let roleParentUid: number; // fresh role kind directly under 160170
  let testRoleUid: number; // fresh role kind under roleParent (exercises cone expansion)

  // Cross-test state
  let playabilityFactUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `rp_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  // ---------------------------------------------------------------
  // Method definitions (data — persisted to the live graph)
  // ---------------------------------------------------------------

  const METHOD_DEFS: Array<{
    name: string;
    params: Array<{ name: string; type: string; required: boolean; description?: string }>;
    returns: Array<{ key: string; description: string }>;
    description: string;
    dsl: string;
  }> = [
    {
      name: 'canPlayRole',
      params: [
        {
          name: 'roleKindUid',
          type: 'uid',
          required: true,
          description: 'UID of the role kind (must specialize role root 160170)',
        },
      ],
      returns: [
        { key: 'role', description: 'The role kind now playable by members of this kind' },
      ],
      description:
        'Declare that members of this kind can play the given role (4714, knowledge order). ' +
        'Guard-skips if the target is not a role kind; no-op if the playability fact already exists.',
      dsl: [
        'let $self = $entityUid.$entityName',
        'let $role = $roleKindUid.$roleKindName',
        `let $roleRoot = ${ROLE_ROOT_UID}`,
        'let $roleCheck = query: $role > 1146 > $roleRoot',
        'guard: $roleCheck exists',
        `let $existing = query: $self > ${CAN_PLAY} > $role`,
        'if: $existing not_exists',
        `  $self > ${CAN_PLAY} > $role`,
        'return $role',
      ].join('\n'),
    },
    {
      name: 'removeRolePlayability',
      params: [
        {
          name: 'factUid',
          type: 'number',
          required: true,
          description: 'UID of the 4714 role-playability fact to remove',
        },
      ],
      returns: [],
      description: 'Remove a role-playability declaration by deprecating its 4714 fact.',
      dsl: 'deprecate: $factUid',
    },
    {
      name: 'getPlayableRoles',
      params: [],
      returns: [
        { key: 'roles', description: 'Role kinds playable by members of this kind' },
      ],
      description: 'List the role kinds playable by members of this kind (4714 facts).',
      dsl: [
        'let $self = $entityUid.$entityName',
        `let $roles = query: $self > ${CAN_PLAY} > *`,
        'return $roles',
      ].join('\n'),
    },
  ];

  // ---------------------------------------------------------------
  // Fixture helpers (direct inserts, mirrors cheeseburger-two-pass)
  // ---------------------------------------------------------------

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

      // ----------------------------------------------------------
      // Define the three methods on 730000 (anything), 1727-wired
      // (isStatic: true). Guarded: defineMethod does NOT dedupe.
      // Left defined after the run — live DB owns the definitions.
      // ----------------------------------------------------------
      for (const def of METHOD_DEFS) {
        const existing = await registry.lookup(ANYTHING_UID, def.name);
        if (!existing) {
          await authorService.defineMethod(
            def.name,
            ANYTHING_UID,
            def.params as any,
            def.dsl,
            def.returns as any,
            def.description,
            true, // isStatic → 1727 wiring
          );
        } else if (existing.definition !== def.dsl) {
          // Self-heal stale definitions from earlier iterations of this spec.
          await authorService.updateDefinition(existing.entityUid!, {
            dsl: def.dsl,
            params: def.params as any,
            returns: def.returns as any,
            description: def.description,
          });
        }
      }

      // ----------------------------------------------------------
      // Fixture: fresh player kind (PO) + fresh role kinds.
      // testRole sits one level BELOW the role root so canPlayRole's
      // `$role > 1146 > 160170` validation exercises the GEL
      // descendant-cone expansion, not just an exact rh match.
      // ----------------------------------------------------------
      playerKindUid = await createKind(
        PHYSICAL_OBJECT_UID,
        'physical object',
        uniqueName('PersonLike'),
      );
      roleParentUid = await createKind(ROLE_ROOT_UID, 'role', uniqueName('domainRole'));
      testRoleUid = await createKind(
        roleParentUid,
        uniqueName('domainRole'),
        uniqueName('greeter'),
      );

      // Warm lineage caches for the dynamically created kinds — method
      // dispatch walks the supertype chain via the cache.
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      const roleLineage = await cacheService.lineageOf(ROLE_ROOT_UID);
      if (poLineage.length === 0 || roleLineage.length === 0) {
        console.warn('Skipping E2E: lineage caches not populated.');
        return;
      }
      await cacheService.addToEntityLineageCache(playerKindUid, [playerKindUid, ...poLineage]);
      await cacheService.addToEntityLineageCache(roleParentUid, [roleParentUid, ...roleLineage]);
      await cacheService.addToEntityLineageCache(testRoleUid, [
        testRoleUid,
        roleParentUid,
        ...roleLineage,
      ]);

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', (err as Error).message);
    }
  }, 30000);

  afterAll(async () => {
    // Clean up fixture facts/entities. Method definitions are intentionally
    // NOT removed — they are the deliverable (live-DB method catalog).
    if (pgPool && createdFactUids.length > 0) {
      try {
        await pgPool.query(`DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`, [
          createdFactUids,
        ]);
      } catch {
        /* ignore */
      }
    }
    if (pgPool && createdEntityUids.length > 0) {
      for (const uid of createdEntityUids) {
        try {
          await pgPool.query(`DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`, [
            uid,
          ]);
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
      collectionUid,
      collectionUid,
    );
    return resolved.raw ?? resolved;
  };

  // =====================================================================
  // Wiring & dispatch
  // =====================================================================

  it('wires all three methods to 730000 via 1727 (static)', async () => {
    if (!servicesReady) return;

    const rows = await pgPool.query(
      `SELECT f_wiring.rel_type_uid, f_wiring.lh_object_uid, f_wiring.rh_object_name
       FROM facts f_wiring
       JOIN facts f_def ON f_def.lh_object_uid = f_wiring.rh_object_uid
       WHERE f_wiring.rel_type_uid IN (1727, 2069)
         AND f_def.rel_type_uid = 1225
         AND f_def.rh_object_name = 'Relica method definition'
         AND f_def.lh_object_name = ANY($1::text[])`,
      [['canPlayRole', 'removeRolePlayability', 'getPlayableRoles']],
    );

    expect(rows.rows).toHaveLength(3);
    const names = rows.rows.map((r) => r.rh_object_name).sort();
    expect(names).toEqual(['canPlayRole', 'getPlayableRoles', 'removeRolePlayability']);
    for (const row of rows.rows) {
      expect(Number(row.rel_type_uid)).toBe(1727);
      expect(Number(row.lh_object_uid)).toBe(ANYTHING_UID);
    }
  });

  it('dispatch resolves canPlayRole for a kind entity from 730000 (1727 path)', async () => {
    if (!servicesReady) return;

    const resolution = await runtime.resolve(playerKindUid, 'canPlayRole', [collectionUid]);

    expect(resolution.resolvedFrom).toBe(ANYTHING_UID);
    expect(resolution.chain).toContain(ANYTHING_UID);
    // The kind entity's own lineage is the dispatch chain (nature=KIND path)
    expect(resolution.chain).toContain(playerKindUid);
    expect(resolution.params.map((p) => p.name)).toEqual(['roleKindUid']);
  });

  // =====================================================================
  // canPlayRole
  // =====================================================================

  it('canPlayRole writes K > 4714 > Y (player-kind-first) when invoked ON the kind', async () => {
    if (!servicesReady) return;

    const result = await invoke(playerKindUid, 'canPlayRole', { roleKindUid: testRoleUid });

    expect(result.guardSkipped).not.toBe(true);
    expect(result.createdFacts).toBeDefined();
    expect(result.createdFacts).toHaveLength(1);
    expect(result.returnMap?.role).toBe(testRoleUid);

    playabilityFactUid = result.createdFacts[0];

    const rows = await pgPool.query(`SELECT * FROM facts WHERE fact_uid = $1`, [
      playabilityFactUid,
    ]);
    expect(rows.rows).toHaveLength(1);
    const fact = rows.rows[0];
    expect(Number(fact.lh_object_uid)).toBe(playerKindUid);
    expect(Number(fact.rel_type_uid)).toBe(CAN_PLAY);
    expect(Number(fact.rh_object_uid)).toBe(testRoleUid);
  });

  it('canPlayRole is a no-op on duplicate invocation (not_exists guard)', async () => {
    if (!servicesReady) return;

    const result = await invoke(playerKindUid, 'canPlayRole', { roleKindUid: testRoleUid });

    expect(result.guardSkipped).not.toBe(true);
    expect(result.createdFacts ?? []).toHaveLength(0);

    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3`,
      [playerKindUid, CAN_PLAY, testRoleUid],
    );
    expect(rows.rows).toHaveLength(1);
  });

  it('canPlayRole guard-skips when roleKindUid is not a role kind (⊄ 160170)', async () => {
    if (!servicesReady) return;

    // playerKindUid is a physical-object kind — not under the role root.
    const result = await invoke(playerKindUid, 'canPlayRole', { roleKindUid: playerKindUid });

    expect(result.guardSkipped).toBe(true);
    expect(result.createdFacts ?? []).toHaveLength(0);

    const rows = await pgPool.query(
      `SELECT fact_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $1`,
      [playerKindUid, CAN_PLAY],
    );
    expect(rows.rows).toHaveLength(0);
  });

  // =====================================================================
  // getPlayableRoles
  // =====================================================================

  it('getPlayableRoles returns the playable role under the stable `roles` key', async () => {
    if (!servicesReady) return;

    const result = await invoke(playerKindUid, 'getPlayableRoles');

    expect(result.returnMap).toBeDefined();
    expect(Array.isArray(result.returnMap.roles)).toBe(true);
    expect(result.returnMap.roles.map(Number)).toContain(testRoleUid);
  });

  // =====================================================================
  // removeRolePlayability
  // =====================================================================

  it('removeRolePlayability deprecates the 4714 fact', async () => {
    if (!servicesReady) return;
    expect(playabilityFactUid).toBeDefined();

    const result = await invoke(playerKindUid, 'removeRolePlayability', {
      factUid: playabilityFactUid,
    });

    expect(result.deletedFacts).toBeDefined();
    expect(result.deletedFacts.map(Number)).toContain(playabilityFactUid);

    const rows = await pgPool.query(`SELECT fact_uid FROM facts WHERE fact_uid = $1`, [
      playabilityFactUid,
    ]);
    expect(rows.rows).toHaveLength(0);
  });

  it('getPlayableRoles returns empty after removal', async () => {
    if (!servicesReady) return;

    const result = await invoke(playerKindUid, 'getPlayableRoles');

    expect(result.returnMap?.roles ?? []).toHaveLength(0);
  });
});
