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
 * Document version lifecycle — newVersion + version readers (#863)
 *
 * Envelope §5 document lifecycle model: a document is a stable **work** node
 * (information) that **5444-includes** its **version slices** (append-only),
 * ordered by **1393** succession. Each slice carries a frozen status aspect
 * (set separately, via addQualifiedAspect — newVersion is status-agnostic).
 *
 * Three instance methods (2069-wired) dispatching on the information root
 * 970002:
 *
 *   newVersion(sliceKindUid, sliceName) — mint a slice, 5444-include it under
 *     the work (append-only), and 1393-chain it to the current head (absent
 *     for the first slice). Status-agnostic.
 *   getVersions()        — the work's included version slices (5444 targets)
 *   getCurrentVersion()  — the 1393-head slice (the one no other slice succeeds)
 *
 * Task 0 (prerequisite): the possessor-side aspect methods are wired to
 * 730044/790123 only, unreachable by information. This spec mounts them on
 * 730067 (individual object — an ancestor of information: information → aspect
 * → individual object) so any information individual can carry a status aspect.
 * The 4 wiring facts + the 3 method definitions are LEFT in the DB (deliverable).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const INFORMATION_UID = 970002; // method mount for the 3 lifecycle methods
const INDIVIDUAL_OBJECT_UID = 730067; // Task-0 aspect-method mount point
const ASPECT_ROOT_UID = 790229;
const DOCUMENT_UID = 490211; // the work + slice kind
const NOTE_UID = 490217; // throwaway note kind (proves Task-0 mount)

const INCLUDES_REL = 5444; // work → slice (append-only inclusion)
const SUCCESSION_REL = 1393; // newer-slice → older-slice
const CLASSIFICATION_REL = 1225;
const QUALIFICATION_REL = 5020; // is qualified as
const QUALIFICATION_OF_REL = 1726; // is a qualification of
const POSSESSION_REL = 1727; // has as aspect
const METHOD_WIRING_REL = 2069; // can have as aspect a (instance-method wiring)

const MOUNT_COLLECTION_UID = 1000000000;

// Existing aspect method entities (looked up 2026-07-04) — mounted on 730067
const ASPECT_METHODS: Array<{ uid: number; name: string }> = [
  { uid: 1000000177, name: 'addQualifiedAspect' },
  { uid: 1000000178, name: 'addQuantitativeAspect' },
  { uid: 1000000179, name: 'removeAspect' },
  { uid: 1000000180, name: 'getAspects' },
];

// ---------------------------------------------------------------------------
// The three method definitions (single source of truth for this issue).
// returnMap keys and params[].name strings are wire API — pinned by asserts.
// ---------------------------------------------------------------------------

const NEW_VERSION_DSL = [
  'let $workRef = $entityUid.$entityName',
  'let $sliceKindRef = $sliceKindUid.$sliceKindName',
  'let $slice = invoke: create($sliceKindRef, name=$sliceName, kindUid=$sliceKindUid)',
  'let $head = query:',
  '  $workRef > 5444 > ?1',
  '  !? > 1393 > ?1',
  'let $headEntity = first($head)',
  'let $inclusion = $workRef > 5444 > $slice',
  'if: $headEntity exists',
  '  let $succession = $slice > 1393 > $headEntity',
  'return:',
  '  newSlice: $slice',
  '  inclusion: $inclusion',
  '  succession: $succession',
].join('\n');

// NOTE: single-line `query:` requires a `*` wildcard on the non-anchor side
// (a `?N` placeholder is only valid in the multi-line / block `query:` form,
// which is what newVersion/getCurrentVersion use for their negated head-find).
// This is the one adjustment from the finalized DSL spec (#863), matching the
// proven single-line `*` style of the aspect readers (getAspects/getQualification).
const GET_VERSIONS_DSL = [
  'let $workRef = $entityUid.$entityName',
  'let $versions = query: $workRef > 5444 > *',
  'return $versions',
].join('\n');

const GET_CURRENT_VERSION_DSL = [
  'let $workRef = $entityUid.$entityName',
  'let $head = query:',
  '  $workRef > 5444 > ?1',
  '  !? > 1393 > ?1',
  'let $current = first($head)',
  'return $current',
].join('\n');

const METHOD_SPECS: Array<{
  name: string;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}> = [
  {
    name: 'newVersion',
    params: [
      {
        name: 'sliceKindUid',
        type: 'number',
        required: true,
        description:
          "Kind to classify the slice as — typically the work's own kind",
      },
      {
        name: 'sliceName',
        type: 'string',
        required: true,
        description: 'Name for the new version slice',
      },
    ],
    returns: [
      { key: 'newSlice', description: 'The created version slice' },
      { key: 'inclusion', description: 'The 5444 inclusion fact' },
      {
        key: 'succession',
        description: 'The 1393 succession fact — absent for the first slice',
      },
    ],
    description:
      'Mint a new version slice of this work: create the slice, append-only 5444-include it under the work, ' +
      'and 1393-chain it to the current head (the slice with no 1393 successor). The first slice has no ' +
      'succession fact. Status-agnostic: set the slice status separately via addQualifiedAspect on the returned slice.',
    dsl: NEW_VERSION_DSL,
  },
  {
    name: 'getVersions',
    params: [],
    returns: [
      {
        key: 'versions',
        description: "The work's included version slices (5444 targets)",
      },
    ],
    description:
      'Read all version slices 5444-included by this work (unordered set; use getCurrentVersion for the 1393-head).',
    dsl: GET_VERSIONS_DSL,
  },
  {
    name: 'getCurrentVersion',
    params: [],
    returns: [
      { key: 'current', description: 'The 1393-head slice (current version)' },
    ],
    description:
      'Read the current version slice of this work: the 5444-included slice that no other slice 1393-succeeds ' +
      '(the head of the succession chain).',
    dsl: GET_CURRENT_VERSION_DSL,
  },
];

describe('Document version lifecycle — E2E (#863)', () => {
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

  // Fixture ontology
  let reviewStatusKindUid: number; // ⊂ 790229 aspect
  let inProgressUid: number; // qualification ⊂ review status
  let underReviewUid: number; // qualification ⊂ review status

  // Fixture individuals / lifecycle state (shared across ordered tests)
  let workUid: number; // a document (490211) individual
  let slice1Uid: number;
  let slice2Uid: number;
  let slice1StatusAspectUid: number;
  let slice2StatusAspectUid: number;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `env863_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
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

  /** Define a lifecycle method on 970002 iff absent (defineMethod has no dedupe). */
  const ensureMethod = async (
    spec: (typeof METHOD_SPECS)[number],
  ): Promise<void> => {
    const existing = await registry.lookup(INFORMATION_UID, spec.name);
    if (existing) return;
    await authorService.defineMethod(
      spec.name,
      INFORMATION_UID,
      spec.params,
      spec.dsl,
      spec.returns,
      spec.description,
      false, // instance-dispatched (2069-wired)
    );
  };

  /** Task 0: mount an existing aspect method on 730067 iff not already wired. */
  const ensureAspectMount = async (method: {
    uid: number;
    name: string;
  }): Promise<void> => {
    const existing = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [INDIVIDUAL_OBJECT_UID, METHOD_WIRING_REL, method.uid],
    );
    if (existing.length > 0) return;
    await factService.submitBinaryFacts([
      {
        lh_object_uid: INDIVIDUAL_OBJECT_UID,
        lh_object_name: 'individual object',
        rel_type_uid: METHOD_WIRING_REL,
        rel_type_name: 'can have as aspect a',
        rh_object_uid: method.uid,
        rh_object_name: method.name,
        collection_uid: MOUNT_COLLECTION_UID,
      },
    ]);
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

      // The possessor-side attach method must exist (seeded on 730044)
      const addQualifiedAspectDef = await registry.lookup(730044, 'addQualifiedAspect');
      if (!addQualifiedAspectDef) {
        console.warn('Skipping E2E: addQualifiedAspect not found in graph.');
        return;
      }

      // ----------------------------------------------------------------
      // Task 0 — mount the four aspect methods on 730067 (idempotent).
      // Deliberately left in the DB (deliverable).
      // ----------------------------------------------------------------
      for (const method of ASPECT_METHODS) {
        await ensureAspectMount(method);
      }

      // ----------------------------------------------------------------
      // Define the three lifecycle methods on 970002 (idempotent).
      // Deliberately left in the DB — the definitions ARE the deliverable.
      // ----------------------------------------------------------------
      for (const spec of METHOD_SPECS) {
        await ensureMethod(spec);
      }

      // ----------------------------------------------------------------
      // Warm the root lineage caches — dispatch walks the supertype chain.
      // ----------------------------------------------------------------
      const informationLineage = await cacheService.lineageOf(INFORMATION_UID);
      const documentLineage = await cacheService.lineageOf(DOCUMENT_UID);
      const aspectLineage = await cacheService.lineageOf(ASPECT_ROOT_UID);
      const noteLineage = await cacheService.lineageOf(NOTE_UID);
      const individualObjLineage = await cacheService.lineageOf(INDIVIDUAL_OBJECT_UID);
      if (
        informationLineage.length === 0 ||
        documentLineage.length === 0 ||
        aspectLineage.length === 0 ||
        noteLineage.length === 0 ||
        individualObjLineage.length === 0
      ) {
        console.warn('Skipping E2E: root lineage caches not populated.');
        return;
      }

      // ----------------------------------------------------------------
      // Fixture ontology: a review-status aspect kind + two qualifications.
      // ----------------------------------------------------------------
      reviewStatusKindUid = await createKind(
        ASPECT_ROOT_UID,
        'aspect',
        uniqueName('review status'),
      );
      inProgressUid = await createKind(
        reviewStatusKindUid,
        uniqueName('review status'),
        uniqueName('in progress'),
      );
      underReviewUid = await createKind(
        reviewStatusKindUid,
        uniqueName('review status'),
        uniqueName('under review'),
      );
      await createFact(
        inProgressUid,
        uniqueName('in progress'),
        QUALIFICATION_OF_REL,
        'is a qualification of',
        reviewStatusKindUid,
        uniqueName('review status'),
      );
      await createFact(
        underReviewUid,
        uniqueName('under review'),
        QUALIFICATION_OF_REL,
        'is a qualification of',
        reviewStatusKindUid,
        uniqueName('review status'),
      );

      await cacheService.addToEntityLineageCache(reviewStatusKindUid, [
        reviewStatusKindUid,
        ...aspectLineage,
      ]);
      for (const uid of [inProgressUid, underReviewUid]) {
        await cacheService.addToEntityLineageCache(uid, [
          uid,
          reviewStatusKindUid,
          ...aspectLineage,
        ]);
      }

      // The work: a document (490211) individual
      workUid = await createIndividual(
        DOCUMENT_UID,
        'document',
        uniqueName('TheWork'),
      );

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: setup failed.', (err as Error).message);
    }
  }, 60000);

  afterAll(async () => {
    // NOTE: the three lifecycle method definitions (+ 2069 wiring on 970002)
    // and the four Task-0 aspect mounts on 730067 are intentionally LEFT in
    // the graph — they are the deliverable of #863.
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
  // Task 0 proof: aspect methods reachable from an information individual
  // =====================================================================

  it('addQualifiedAspect dispatches on an information individual after the 730067 mount', async () => {
    if (!servicesReady) return;

    // A throwaway note (490217) individual — information, not a physical object.
    const noteUid = await createIndividual(NOTE_UID, 'note', uniqueName('scratchNote'));

    const raw = await invokeOn(noteUid, 'addQualifiedAspect', {
      aspectKindUid: reviewStatusKindUid,
      qualificationUid: inProgressUid,
    });

    const aspectUid = Number(raw.returnMap?.aspect);
    expect(aspectUid).toBeGreaterThan(0);
    createdEntityUids.push(aspectUid);

    // The status aspect was actually written: a 5020 fact to in-progress
    const qualFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [aspectUid, QUALIFICATION_REL],
    );
    expect(qualFacts.length).toBe(1);
    expect(Number(qualFacts[0].rh_object_uid)).toBe(inProgressUid);

    // ...and the note possesses it (1727)
    const possessionFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [noteUid, POSSESSION_REL, aspectUid],
    );
    expect(possessionFacts.length).toBe(1);
  }, 30000);

  // =====================================================================
  // newVersion — first slice (no succession)
  // =====================================================================

  it('newVersion mints slice 1, 5444-includes it, and writes NO 1393 (first slice)', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(workUid, 'newVersion', {
      sliceKindUid: DOCUMENT_UID,
      sliceName: uniqueName('v1'),
    });

    slice1Uid = Number(raw.returnMap?.newSlice);
    expect(slice1Uid).toBeGreaterThan(0);
    createdEntityUids.push(slice1Uid);

    // newSlice is the first return key (non-destructured capture contract)
    expect(Object.keys(raw.returnMap)[0]).toBe('newSlice');

    // The slice is classified under the document kind
    const classRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [slice1Uid, CLASSIFICATION_REL],
    );
    expect(classRows.length).toBe(1);
    expect(Number(classRows[0].rh_object_uid)).toBe(DOCUMENT_UID);

    // work > 5444 > slice1 exists (and the inclusion fact UID is returned)
    const inclusionRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [workUid, INCLUDES_REL, slice1Uid],
    );
    expect(inclusionRows.length).toBe(1);
    expect(Number(raw.returnMap.inclusion)).toBe(Number(inclusionRows[0].fact_uid));

    // No 1393 succession fact references slice1 (first slice)
    const successionRows = await queryFacts(
      'rel_type_uid = $1 AND (lh_object_uid = $2 OR rh_object_uid = $2)',
      [SUCCESSION_REL, slice1Uid],
    );
    expect(successionRows.length).toBe(0);
    expect(raw.returnMap.succession).toBeUndefined();
  }, 30000);

  it('addQualifiedAspect sets slice 1 status to in-progress (slice is information)', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(slice1Uid, 'addQualifiedAspect', {
      aspectKindUid: reviewStatusKindUid,
      qualificationUid: inProgressUid,
    });
    slice1StatusAspectUid = Number(raw.returnMap?.aspect);
    expect(slice1StatusAspectUid).toBeGreaterThan(0);
    createdEntityUids.push(slice1StatusAspectUid);

    const qualFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [slice1StatusAspectUid, QUALIFICATION_REL],
    );
    expect(qualFacts.length).toBe(1);
    expect(Number(qualFacts[0].rh_object_uid)).toBe(inProgressUid);
  }, 30000);

  // =====================================================================
  // newVersion — second slice (append-only + succession)
  // =====================================================================

  it('newVersion mints slice 2, keeps BOTH 5444 facts (append-only), and chains slice2 > 1393 > slice1', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(workUid, 'newVersion', {
      sliceKindUid: DOCUMENT_UID,
      sliceName: uniqueName('v2'),
    });

    slice2Uid = Number(raw.returnMap?.newSlice);
    expect(slice2Uid).toBeGreaterThan(0);
    expect(slice2Uid).not.toBe(slice1Uid);
    createdEntityUids.push(slice2Uid);

    // Append-only: both inclusion facts present
    const inclusionRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = ANY($3::bigint[])',
      [workUid, INCLUDES_REL, [slice1Uid, slice2Uid]],
    );
    const includedSlices = inclusionRows.map((r) => Number(r.rh_object_uid));
    expect(includedSlices).toEqual(expect.arrayContaining([slice1Uid, slice2Uid]));
    expect(inclusionRows.length).toBe(2);

    // slice2 > 1393 > slice1 (succession fact returned)
    const successionRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [slice2Uid, SUCCESSION_REL, slice1Uid],
    );
    expect(successionRows.length).toBe(1);
    expect(Number(raw.returnMap.succession)).toBe(Number(successionRows[0].fact_uid));
  }, 30000);

  it('addQualifiedAspect sets slice 2 status to under-review', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(slice2Uid, 'addQualifiedAspect', {
      aspectKindUid: reviewStatusKindUid,
      qualificationUid: underReviewUid,
    });
    slice2StatusAspectUid = Number(raw.returnMap?.aspect);
    expect(slice2StatusAspectUid).toBeGreaterThan(0);
    createdEntityUids.push(slice2StatusAspectUid);

    const qualFacts = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [slice2StatusAspectUid, QUALIFICATION_REL],
    );
    expect(qualFacts.length).toBe(1);
    expect(Number(qualFacts[0].rh_object_uid)).toBe(underReviewUid);
  }, 30000);

  // =====================================================================
  // Readers
  // =====================================================================

  it('getCurrentVersion returns slice 2 (the 1393-head)', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(workUid, 'getCurrentVersion');
    expect(Number(raw.returnMap?.current)).toBe(slice2Uid);
  }, 30000);

  it('getVersions returns both slice 1 and slice 2', async () => {
    if (!servicesReady) return;

    const raw = await invokeOn(workUid, 'getVersions');
    const versions = raw.returnMap?.versions;
    expect(Array.isArray(versions)).toBe(true);
    expect(versions.map(Number)).toEqual(
      expect.arrayContaining([slice1Uid, slice2Uid]),
    );
    expect(versions.length).toBe(2);
  }, 30000);

  // =====================================================================
  // Status-per-slice: each slice's frozen status is independently resolvable
  // =====================================================================

  it('status at slice 1 is in-progress and at slice 2 is under-review (per-slice frozen status)', async () => {
    if (!servicesReady) return;

    const s1 = await invokeOn(slice1StatusAspectUid, 'getQualification');
    expect(Number(s1.returnMap?.qualification)).toBe(inProgressUid);

    const s2 = await invokeOn(slice2StatusAspectUid, 'getQualification');
    expect(Number(s2.returnMap?.qualification)).toBe(underReviewUid);
  }, 30000);
});
