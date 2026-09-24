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
import type { ParamDef, MethodReturnEntry } from '@relica/websocket-contracts';

/**
 * Ownership method set — owns / removeOwnership / getOwned / getOwner (#870)
 *
 * Envelope §9 (T2). Four thin DSL methods (2 writers + 2 readers) mounted on the
 * universal root 730000 ("anything") via 2069 (instance-dispatched), over rel 4907
 * "ownership", which is owner-first: `owner → 4907 → owned` (role-1 640082 owner,
 * role-2 4906 owned; verified live DB).
 *
 *   owns(ownedUid)          — write `$self > 4907 > $owned` (dup-guard; presentOn shape)
 *   removeOwnership(ownedUid) — delete that fact by match (removeFromLocation shape)
 *   getOwned                — `query: $self > 4907 > *`
 *   getOwner                — `query: * > 4907 > $self`
 *
 * The four definitions are authored via MethodAuthorService.defineMethod and
 * deliberately LEFT in the graph — the definitions ARE the deliverable of #870.
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const ANYTHING_UID = 730000; // method mount (universal root)
const PHYSICAL_OBJECT_UID = 730044; // fixture kind parent (owner/owned are physical objects)
const OWNERSHIP_REL = 4907; // "ownership" — owner-first (owner → 4907 → owned)

// ---------------------------------------------------------------------------
// The four method definitions (single source of truth for this issue).
// returnMap keys are wire API — pinned by asserts. Mirrored verbatim into
// seed_xls/099.
//
//  - owns: dup-guarded single-fact writer (template = presentOn). On a duplicate
//    the `if: $existing not_exists` block skips, `$f` never binds, `return $f`
//    yields null — idempotent, no second fact.
//  - removeOwnership: query-by-match → for_each → deprecate (template =
//    removeFromLocation). Takes ownedUid (not a factUid), so it must find the fact.
//  - getOwned / getOwner: single-line `query:` with a `*` wildcard on the
//    non-anchor side (reader form proven by #869).
// ---------------------------------------------------------------------------

const OWNS_DSL = [
  'let $self = $entityUid.$entityName',
  'let $owned = $ownedUid.$ownedName',
  `let $existing = query: $self > ${OWNERSHIP_REL} > $owned`,
  'if: $existing not_exists',
  `  let $f = $self > ${OWNERSHIP_REL} > $owned`,
  'return $f',
].join('\n');

const REMOVE_OWNERSHIP_DSL = [
  'let $self = $entityUid.$entityName',
  'let $owned = $ownedUid.$ownedName',
  `let [$facts, $entities] = query: $self > ${OWNERSHIP_REL} > $owned`,
  'for_each $f, $e in $facts, $entities:',
  '  deprecate: $f',
].join('\n');

const GET_OWNED_DSL = [
  'let $self = $entityUid.$entityName',
  `let $owned = query: $self > ${OWNERSHIP_REL} > *`,
  'return $owned',
].join('\n');

const GET_OWNER_DSL = [
  'let $self = $entityUid.$entityName',
  `let $owner = query: * > ${OWNERSHIP_REL} > $self`,
  'return $owner',
].join('\n');

const METHOD_SPECS: Array<{
  name: string;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}> = [
  {
    name: 'owns',
    params: [
      {
        name: 'ownedUid',
        type: 'uid',
        required: true,
        description: 'UID of the entity this entity comes to own',
      },
    ],
    returns: [
      {
        key: 'f',
        description:
          'The created ownership fact (`self → 4907 → owned`); null if it already existed',
      },
    ],
    description:
      'Assert ownership: this entity owns `ownedUid` (`self → 4907 → owned`, owner-first). ' +
      'Dup-guarded — a repeat call is a no-op (submitBinaryFacts has no ON CONFLICT).',
    dsl: OWNS_DSL,
  },
  {
    name: 'removeOwnership',
    params: [
      {
        name: 'ownedUid',
        type: 'uid',
        required: true,
        description: 'UID of the owned entity whose ownership fact should be removed',
      },
    ],
    returns: [],
    description:
      'Retract ownership: delete the `self → 4907 → owned` fact(s) for `ownedUid`. ' +
      'Matches by triple (not factUid). Inverse of owns.',
    dsl: REMOVE_OWNERSHIP_DSL,
  },
  {
    name: 'getOwned',
    params: [],
    returns: [
      {
        key: 'owned',
        description: 'The entities this entity owns (4907 targets; unordered set)',
      },
    ],
    description:
      'Read what this entity owns: every entity it is the owner of (`self > 4907 > *`). ' +
      'Complements owns.',
    dsl: GET_OWNED_DSL,
  },
  {
    name: 'getOwner',
    params: [],
    returns: [
      {
        key: 'owner',
        description: 'The owner(s) of this entity (4907 source; typically one)',
      },
    ],
    description:
      'Read who owns this entity: the owner(s) that hold it (`* > 4907 > self`).',
    dsl: GET_OWNER_DSL,
  },
];

describe('Ownership methods — E2E (#870)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let gellishBaseService: GellishBaseService;
  let factService: FactService;
  let uidService: UIDService;
  let registry: MethodRegistry;
  let runtime: MethodRuntimeService;
  let authorService: MethodAuthorService;
  let servicesReady = false;

  let collectionUid: number;

  // Fixture ontology / individuals (shared across ordered lifecycle tests)
  let poKindUid: number; // ⊂ 730044 physical object
  let ownerUid: number; // the owner individual
  const ownedUids: number[] = []; // three owned individuals
  let lonelyUid: number; // an individual with no ownership facts either way

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `env870_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

  const unwrap = (result: any) => result?.raw ?? result;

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

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  const ownershipFacts = (lh: number, rh: number) =>
    queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [lh, OWNERSHIP_REL, rh],
    );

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
    if (Array.isArray(raw?.createdFacts)) {
      createdFactUids.push(...raw.createdFacts.map(Number));
    }
    return raw;
  };

  /** Define a method on 730000 iff absent (defineMethod has no dedupe). */
  const ensureMethod = async (
    spec: (typeof METHOD_SPECS)[number],
  ): Promise<void> => {
    const existing = await registry.lookup(ANYTHING_UID, spec.name);
    if (existing) return;
    await authorService.defineMethod(
      spec.name,
      ANYTHING_UID,
      spec.params,
      spec.dsl,
      spec.returns,
      spec.description,
      false, // instance-dispatched (2069-wired)
    );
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

      // ----------------------------------------------------------------
      // Define all four methods on 730000 (idempotent). Deliberately LEFT
      // in the graph — the definitions ARE the deliverable of #870.
      // ----------------------------------------------------------------
      for (const spec of METHOD_SPECS) {
        await ensureMethod(spec);
      }

      // ----------------------------------------------------------------
      // Warm the physical-object lineage — dispatch walks the supertype
      // chain up to the 730000 mount. lineageOf(730044) includes 730000.
      // ----------------------------------------------------------------
      const poLineage = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);
      if (poLineage.length === 0 || !poLineage.includes(ANYTHING_UID)) {
        console.warn(
          'Skipping E2E: physical-object lineage cache not populated or missing 730000.',
        );
        return;
      }

      // ----------------------------------------------------------------
      // Fixture: a physical-object kind, an owner, three owned, one lonely.
      // ----------------------------------------------------------------
      poKindUid = await createKind(
        PHYSICAL_OBJECT_UID,
        'physical object',
        uniqueName('Asset'),
      );
      await cacheService.addToEntityLineageCache(poKindUid, [
        poKindUid,
        ...poLineage,
      ]);

      ownerUid = await createIndividual(
        poKindUid,
        uniqueName('Asset'),
        uniqueName('Owner'),
      );
      for (let i = 1; i <= 3; i++) {
        const ownedUid = await createIndividual(
          poKindUid,
          uniqueName('Asset'),
          uniqueName(`owned${i}`),
        );
        ownedUids.push(ownedUid);
      }
      lonelyUid = await createIndividual(
        poKindUid,
        uniqueName('Asset'),
        uniqueName('Lonely'),
      );

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 60000);

  afterAll(async () => {
    // NOTE: the four method definitions (+ 2069 wiring on 730000) are
    // intentionally LEFT in the graph — they are the deliverable of #870.
    if (pgPool && servicesReady) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
          );
        } catch { /* ignore */ }
      }
      // Belt-and-suspenders: remove any ownership facts among fixture entities
      // (covers facts written by `owns` whose UID wasn't captured).
      const fixtureUids = [ownerUid, ...ownedUids, lonelyUid].filter(Boolean);
      if (fixtureUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE rel_type_uid = $1 AND (lh_object_uid = ANY($2::bigint[]) OR rh_object_uid = ANY($2::bigint[]))`,
            [OWNERSHIP_REL, fixtureUids],
          );
        } catch { /* ignore */ }
      }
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
  // owns — write ownership (dup-guarded)
  // =====================================================================

  it('owns writes a single owner-first 4907 fact', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(ownerUid, 'owns', { ownedUid: ownedUids[0] });
    // returnMap.f is the created fact (shape is resolver-dependent) — assert on DB.
    expect(raw.returnMap?.f).toBeDefined();

    const rows = await ownershipFacts(ownerUid, ownedUids[0]);
    expect(rows).toHaveLength(1);
  }, 30000);

  it('owns is idempotent — a repeat call creates no second fact (dup-guard)', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(ownerUid, 'owns', { ownedUid: ownedUids[0] });
    // Guard-skip: the `if:` block did not run, so no new fact was captured.
    expect(raw.returnMap?.f === undefined || raw.returnMap?.f === null).toBe(true);

    const rows = await ownershipFacts(ownerUid, ownedUids[0]);
    expect(rows).toHaveLength(1);
  }, 30000);

  // =====================================================================
  // getOwned — what an owner owns
  // =====================================================================

  it('getOwned returns every owned entity', async () => {
    if (!servicesReady) return;

    // Wire the remaining two owned entities.
    await invokeOn(ownerUid, 'owns', { ownedUid: ownedUids[1] });
    await invokeOn(ownerUid, 'owns', { ownedUid: ownedUids[2] });

    const raw = await invokeOn(ownerUid, 'getOwned');
    const owned = raw.returnMap?.owned;
    expect(Array.isArray(owned)).toBe(true);
    expect(owned.map(Number)).toEqual(expect.arrayContaining(ownedUids));
    expect(owned.length).toBe(3);
  }, 30000);

  // =====================================================================
  // getOwner — who owns an entity
  // =====================================================================

  it('getOwner resolves the owner of an owned entity', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(ownedUids[0], 'getOwner');
    const owner = raw.returnMap?.owner;
    expect(Array.isArray(owner)).toBe(true);
    expect(owner.map(Number)).toEqual([ownerUid]);
  }, 30000);

  // =====================================================================
  // removeOwnership — retract ownership (delete by match)
  // =====================================================================

  it('removeOwnership deletes the ownership fact and drops it from getOwned', async () => {
    if (!servicesReady) return;

    await invokeOn(ownerUid, 'removeOwnership', { ownedUid: ownedUids[0] });

    const rows = await ownershipFacts(ownerUid, ownedUids[0]);
    expect(rows).toHaveLength(0);

    const raw = await invokeOn(ownerUid, 'getOwned');
    const owned = (raw.returnMap?.owned ?? []).map(Number);
    expect(owned).not.toContain(ownedUids[0]);
    expect(owned.length).toBe(2);
    expect(owned).toEqual(expect.arrayContaining([ownedUids[1], ownedUids[2]]));
  }, 30000);

  // =====================================================================
  // Empty cases — an entity with no ownership either way
  // =====================================================================

  it('getOwned / getOwner on an unrelated entity return empty sets', async () => {
    if (!servicesReady) return;

    const ownedRaw = await invokeOn(lonelyUid, 'getOwned');
    const owned = ownedRaw.returnMap?.owned;
    expect(owned === undefined || (Array.isArray(owned) && owned.length === 0)).toBe(true);

    const ownerRaw = await invokeOn(lonelyUid, 'getOwner');
    const owner = ownerRaw.returnMap?.owner;
    expect(owner === undefined || (Array.isArray(owner) && owner.length === 0)).toBe(true);
  }, 30000);
});
