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
 * Occurrence composition readers — getSubOccurrences / getWholeOccurrence (#869)
 *
 * Envelope §9 (T2). Two thin DSL query readers mounted on the occurrence root
 * 193671 via 2069 (instance-dispatched). They complement the `addPart` writer
 * (rel 1254, "composition of an occurrence"), which writes `part → 1254 → whole`
 * (LH=part, RH=whole; verified add-part.e2e.spec.ts).
 *
 *   getSubOccurrences() — the parts of this whole:  `query: * > 1254 > $self`
 *   getWholeOccurrence() — the whole(s) this is part of: `query: $self > 1254 > *`
 *
 * Both return the raw query-result array (symmetric, lossless — matches the
 * issue's literal query spec and the getVersions reader precedent). A whole has
 * many parts; a part typically has one whole (single-element array).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const OCCURRENCE_UID = 193671; // method mount (occurrence root)
const IS_PART_OF_REL = 1254; // composition of an occurrence (part → whole)

// ---------------------------------------------------------------------------
// The two reader definitions (single source of truth for this issue).
// returnMap keys are wire API — pinned by asserts. Single-line `query:` uses a
// `*` wildcard on the non-anchor side (LH-wildcard form proven by getCarriers /
// aspect-possessor readers). Mirrored verbatim into seed_xls/099.
// ---------------------------------------------------------------------------

const GET_SUB_OCCURRENCES_DSL = [
  'let $self = $entityUid.$entityName',
  `let $parts = query: * > ${IS_PART_OF_REL} > $self`,
  'return $parts',
].join('\n');

const GET_WHOLE_OCCURRENCE_DSL = [
  'let $self = $entityUid.$entityName',
  `let $whole = query: $self > ${IS_PART_OF_REL} > *`,
  'return $whole',
].join('\n');

const METHOD_SPECS: Array<{
  name: string;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}> = [
  {
    name: 'getSubOccurrences',
    params: [],
    returns: [
      {
        key: 'parts',
        description:
          'The sub-occurrences composing this whole (1254 parts; unordered set)',
      },
    ],
    description:
      'Read the parts of this occurrence: every sub-occurrence 1254-composed into this whole ' +
      '(`* > 1254 > self`). Complements addPart.',
    dsl: GET_SUB_OCCURRENCES_DSL,
  },
  {
    name: 'getWholeOccurrence',
    params: [],
    returns: [
      {
        key: 'whole',
        description:
          'The whole occurrence(s) this is a part of (1254 target; typically one)',
      },
    ],
    description:
      'Read the whole this occurrence is part of: the occurrence(s) into which this one is ' +
      '1254-composed (`self > 1254 > *`).',
    dsl: GET_WHOLE_OCCURRENCE_DSL,
  },
];

describe('Occurrence composition readers — E2E (#869)', () => {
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

  // Fixture ontology / individuals (shared across ordered tests)
  let wholeKindUid: number; // ⊂ 193671 occurrence
  let partKindUid: number; // ⊂ 193671 occurrence
  let wholeUid: number; // a whole-occurrence individual
  const partUids: number[] = []; // sub-occurrence individuals wired into wholeUid
  let orphanPartUid: number; // a part-kind individual with NO 1254 fact (leaf)

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `env869_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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

  const createFact = async (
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
    );
    const raw = unwrap(result);
    if (Array.isArray(raw?.createdFacts)) {
      createdFactUids.push(...raw.createdFacts.map(Number));
    }
    return raw;
  };

  /** Define a reader on 193671 iff absent (defineMethod has no dedupe). */
  const ensureMethod = async (
    spec: (typeof METHOD_SPECS)[number],
  ): Promise<void> => {
    const existing = await registry.lookup(OCCURRENCE_UID, spec.name);
    if (existing) return;
    await authorService.defineMethod(
      spec.name,
      OCCURRENCE_UID,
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
      // Define both readers on 193671 (idempotent). Deliberately LEFT in
      // the graph — the definitions ARE the deliverable of #869.
      // ----------------------------------------------------------------
      for (const spec of METHOD_SPECS) {
        await ensureMethod(spec);
      }

      // ----------------------------------------------------------------
      // Warm the occurrence lineage — dispatch walks the supertype chain.
      // ----------------------------------------------------------------
      const occurrenceLineage = await cacheService.lineageOf(OCCURRENCE_UID);
      if (occurrenceLineage.length === 0) {
        console.warn('Skipping E2E: occurrence lineage cache not populated.');
        return;
      }

      // ----------------------------------------------------------------
      // Fixture ontology: whole + part occurrence kinds (both ⊂ 193671).
      // ----------------------------------------------------------------
      wholeKindUid = await createKind(
        OCCURRENCE_UID,
        'occurrence',
        uniqueName('AssemblyProcess'),
      );
      partKindUid = await createKind(
        OCCURRENCE_UID,
        'occurrence',
        uniqueName('AssemblyStep'),
      );
      await cacheService.addToEntityLineageCache(wholeKindUid, [
        wholeKindUid,
        ...occurrenceLineage,
      ]);
      await cacheService.addToEntityLineageCache(partKindUid, [
        partKindUid,
        ...occurrenceLineage,
      ]);

      // The whole occurrence + three sub-occurrences wired part → 1254 → whole.
      wholeUid = await createIndividual(
        wholeKindUid,
        uniqueName('AssemblyProcess'),
        uniqueName('TheAssembly'),
      );
      for (let i = 1; i <= 3; i++) {
        const partUid = await createIndividual(
          partKindUid,
          uniqueName('AssemblyStep'),
          uniqueName(`step${i}`),
        );
        await createFact(
          partUid,
          uniqueName(`step${i}`),
          IS_PART_OF_REL,
          'is a part of',
          wholeUid,
          uniqueName('TheAssembly'),
        );
        partUids.push(partUid);
      }

      // A leaf part-kind individual with NO 1254 fact (empty-result case).
      orphanPartUid = await createIndividual(
        partKindUid,
        uniqueName('AssemblyStep'),
        uniqueName('orphanStep'),
      );

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 60000);

  afterAll(async () => {
    // NOTE: the two reader definitions (+ 2069 wiring on 193671) are
    // intentionally LEFT in the graph — they are the deliverable of #869.
    if (pgPool && servicesReady) {
      if (createdFactUids.length > 0) {
        try {
          await pgPool.query(
            `DELETE FROM facts WHERE fact_uid = ANY($1::bigint[])`,
            [createdFactUids],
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
  // getSubOccurrences — parts of a whole
  // =====================================================================

  it('getSubOccurrences returns all three sub-occurrences of the whole', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(wholeUid, 'getSubOccurrences');
    const parts = raw.returnMap?.parts;
    expect(Array.isArray(parts)).toBe(true);
    expect(parts.map(Number)).toEqual(expect.arrayContaining(partUids));
    expect(parts.length).toBe(3);
  }, 30000);

  it('getSubOccurrences on a leaf occurrence (no parts) returns an empty set', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(orphanPartUid, 'getSubOccurrences');
    const parts = raw.returnMap?.parts;
    // Empty query result — either an empty array or no key; both mean "no parts".
    expect(parts === undefined || (Array.isArray(parts) && parts.length === 0)).toBe(true);
  }, 30000);

  // =====================================================================
  // getWholeOccurrence — the whole a part belongs to
  // =====================================================================

  it('getWholeOccurrence returns the whole for each sub-occurrence', async () => {
    if (!servicesReady) return;

    for (const partUid of partUids) {
      const raw = await invokeOn(partUid, 'getWholeOccurrence');
      const whole = raw.returnMap?.whole;
      expect(Array.isArray(whole)).toBe(true);
      expect(whole.map(Number)).toEqual([wholeUid]);
    }
  }, 30000);

  it('getWholeOccurrence on an orphan occurrence (not a part) returns an empty set', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(orphanPartUid, 'getWholeOccurrence');
    const whole = raw.returnMap?.whole;
    expect(whole === undefined || (Array.isArray(whole) && whole.length === 0)).toBe(true);
  }, 30000);
});
