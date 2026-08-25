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
 * Intended-subject methods — E2E (#1016)
 *
 * A goal is a STATE individual bearing an intention, created deliberately
 * WITHOUT 5448 "being in state" occupancy — the subject is not in the desired
 * state yet. This suite (1) mints the relation kind that links a goal to its
 * concerned subject and (2) authors the writer/reader pair on 790123 state.
 *
 *   `intended being in state` ⊂ 4658 "binary relation between individual
 *   things" — a SIBLING of 5448, NOT a subtype, so every 5448 cone read
 *   (getCurrentStates/getStates) and =5448 exact read stays clean of
 *   prospective facts. Roles: 4731 → 5450 "adopter of state" (reused verbatim
 *   from 5448), 4733 → 5114 "objective" (deliberate divergence from 5448's
 *   5451 "adopted state" — the state is an OBJECTIVE, not an adoption).
 *   Storage is adopter-first, matching 5448: `subject > rel > goal`.
 *
 *   setIntendedSubject(subjectUid) → { subject }
 *     Dup-guarded on the exact triple (`$subject > =rel > $self`); accumulate
 *     semantics (owns-pattern #870) — a goal may carry several subjects.
 *
 *   getIntendedSubject() → { subjects }
 *     `* > =rel > $self` — EXACT match. 4658 has 15+ direct subtypes incl.
 *     5448 itself, so a bare (cone) read at any 4658-family relation would
 *     sweep siblings; `=` everywhere, reader AND dup-guard.
 *
 * The relation UID is runtime-minted (lookup-first, `defineRelationKind` #851
 * on a miss), so the DSL is built by a function of the resolved UID; re-runs
 * resolve the same UID and `ensureMethod`'s DSL comparison stays stable.
 *
 * The mint and both method definitions are authored in beforeAll and are
 * intentionally LEFT IN THE DB: running this suite IS the deploy/reconcile
 * path (#1015/#859 precedent).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const STATE_KIND_UID = 790123; // mount kind (state) — occurrence ⊂ state
const ACTIVITY_KIND_UID = 193437; // occurrence-lineage fixture kind
const PHYSICAL_OBJECT_UID = 730044; // subject fixture kind
const RELATION_ROOT_UID = 2850; // defineRelationKind's 1727 mount

const BINARY_INDIVIDUAL_REL = 4658; // binary relation between individual things
const BEING_IN_STATE_REL = 5448; // actual occupancy — the sibling to stay clear of
const ADOPTER_OF_STATE_ROLE = 5450;
const OBJECTIVE_ROLE = 5114;
const ADOPTED_STATE_ROLE = 5451; // 5448's role-2 — must NOT be on the new kind

const INTENDED_REL_NAME = 'intended being in state';
const INTENDED_REL_DEFINITION =
  'indicates that the relator is intended (but not asserted) to be in a state; the state is the objective to be achieved or avoided.';

const buildMethodSpecs = (
  intendedRel: number,
): Array<{
  name: string;
  params: ParamDef[];
  returns: MethodReturnEntry[];
  description: string;
  dsl: string;
}> => [
  {
    name: 'setIntendedSubject',
    params: [
      {
        name: 'subjectUid',
        type: 'uid',
        required: true,
        description:
          'The individual this goal state is about (the intended adopter of the state)',
      },
    ],
    returns: [
      {
        key: 'subject',
        description: 'The subject entity linked to this goal state',
      },
    ],
    description: `Link this goal state to its concerned subject: writes \`subject > ${intendedRel} > self\` (adopter-first, matching 5448 storage) under \`intended being in state\` — a SIBLING of 5448 under 4658, so no 5448 occupancy is asserted and current-state reads stay clean. Duplicate-safe: the exact triple is checked with =${intendedRel} (never the 4658 cone) and re-linking the same subject is a no-op. Accumulates: a goal may carry several subjects.`,
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      'let $subjectRef = $subjectUid.$subjectName',
      `let $existing = query: $subjectRef > =${intendedRel} > $selfRef`,
      'if: $existing not_exists',
      `  let $f = $subjectRef > ${intendedRel} > $selfRef`,
      'return:',
      '  subject: $subjectRef',
    ].join('\n'),
  },
  {
    name: 'getIntendedSubject',
    params: [],
    returns: [
      {
        key: 'subjects',
        description:
          'Subject entity UIDs linked to this goal state via =intended-being-in-state (exact; 0/1/N)',
      },
    ],
    description: `Read the subjects this goal state is about: \`* > =${intendedRel} > self\`, EXACT-matched — the 4658 cone (15+ siblings incl. 5448 "being in state") is never swept, so actual occupancies are never reported as intentions.`,
    dsl: [
      'let $selfRef = $entityUid.$entityName',
      `let $subjects = query: * > =${intendedRel} > $selfRef`,
      'return:',
      '  subjects: $subjects',
    ].join('\n'),
  },
];

describe('Intended-subject methods — E2E (#1016)', () => {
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
  let mintCollectionUid: number; // where the relation kind lands (vocabulary home)
  let intendedRel: number; // runtime-resolved (lookup-first mint)

  // Fixture individuals
  let goalUid: number; // state-classified goal (direct 790123), NO 5448 occupancy
  let occGoalUid: number; // activity-classified goal (occurrence lineage)
  let subjectUid: number; // physical object — the intended adopter
  let subject2Uid: number; // second subject (accumulate semantics)
  let actualStateUid: number; // a state subject2 ACTUALLY occupies (5448)

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const suffix = `is1016_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const uniqueName = (prefix: string) => `${prefix}_${suffix}`;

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

  /** Direct fact insert (fixture-only; bypasses the method runtime). */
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

  /**
   * The harness's `collectionUid` is an arbitrary pick (#943 lore) — fine for
   * fixtures, wrong for a deliverable kind. Minted vocabulary lives in the
   * operator's facts collection (#1010 precedent); its UID is seed-allocated,
   * so resolve by name (both apostrophe spellings are live).
   */
  const resolveMintCollection = async (): Promise<number> => {
    const res = await pgPool.query(
      `SELECT collection_uid FROM facts
       WHERE collection_name IN ('Marc''s Facts', 'Marc’s Facts') AND collection_uid > 0
       GROUP BY collection_uid ORDER BY COUNT(*) DESC LIMIT 1`,
    );
    return res.rows.length ? Number(res.rows[0].collection_uid) : collectionUid;
  };

  /**
   * Lookup-first mint of the relation kind. The mint IS a deliverable: its
   * facts are never tracked for cleanup. defineRelationKind does not dedupe
   * (#851), hence the lookup.
   */
  const ensureIntendedRel = async (): Promise<number> => {
    const rows = await queryFacts(
      'rel_type_uid = 1146 AND lh_object_name = $1 AND rh_object_uid = $2',
      [INTENDED_REL_NAME, BINARY_INDIVIDUAL_REL],
    );
    if (rows.length > 0) return Number(rows[0].lh_object_uid);

    const result: ResolvedResult = await runtime.invoke(
      RELATION_ROOT_UID,
      'defineRelationKind',
      {
        name: INTENDED_REL_NAME,
        supertypeUid: BINARY_INDIVIDUAL_REL,
        role1Uid: ADOPTER_OF_STATE_ROLE,
        role2Uid: OBJECTIVE_ROLE,
        definition: INTENDED_REL_DEFINITION,
      },
      [collectionUid, mintCollectionUid],
      null,
      mintCollectionUid,
    );
    const raw = unwrap(result);
    const newKind = Number(raw?.returnMap?.newKind);
    if (!(newKind > 0)) {
      throw new Error(
        `defineRelationKind returned no newKind: ${JSON.stringify(raw?.returnMap)}`,
      );
    }
    return newKind;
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
    );
    const raw = unwrap(result);
    if (raw?.createdFacts?.length)
      createdFactUids.push(...raw.createdFacts.map(Number));
    return raw;
  };

  /** Rows `* > =intendedRel > goal` at the SQL level. */
  const intendedFactsOf = async (goal: number): Promise<any[]> =>
    queryFacts('rh_object_uid = $1 AND rel_type_uid = $2', [goal, intendedRel]);

  const subjectsOf = async (goal: number): Promise<number[]> => {
    const r = await invokeOn(goal, 'getIntendedSubject');
    return (r.returnMap?.subjects ?? []).map(Number).sort();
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

      // The mint primitive and the state-side reader used for non-interference
      const primitiveLookups = await Promise.all([
        registry.lookup(RELATION_ROOT_UID, 'defineRelationKind'),
        registry.lookup(PHYSICAL_OBJECT_UID, 'getCurrentStates'),
      ]);
      if (primitiveLookups.some((d) => !d)) {
        console.warn(
          'Skipping E2E: defineRelationKind / getCurrentStates not found in graph.',
        );
        return;
      }

      // Deliverable 1: the relation kind (lookup-first, left in DB)
      mintCollectionUid = await resolveMintCollection();
      intendedRel = await ensureIntendedRel();

      // Deliverable 2: the two methods on 790123 (idempotent, left in DB)
      for (const spec of buildMethodSpecs(intendedRel)) {
        await ensureMethod(spec);
      }

      // Fixtures
      goalUid = await createIndividual(
        STATE_KIND_UID,
        'state',
        uniqueName('RoofFixedGoal'),
      );
      occGoalUid = await createIndividual(
        ACTIVITY_KIND_UID,
        'activity',
        uniqueName('OccGoal'),
      );
      subjectUid = await createIndividual(
        PHYSICAL_OBJECT_UID,
        'physical object',
        uniqueName('Roof'),
      );
      subject2Uid = await createIndividual(
        PHYSICAL_OBJECT_UID,
        'physical object',
        uniqueName('Gutter'),
      );
      actualStateUid = await createIndividual(
        STATE_KIND_UID,
        'state',
        uniqueName('GutterCloggedState'),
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
  // Relation kind — mint correctness
  // ==================================================================

  itIfReady(
    'mints `intended being in state` ⊂ 4658 with 4731→5450 / 4733→5114 and the definition on the 1146 fact',
    async () => {
      expect(intendedRel).toBeGreaterThan(0);

      // 1146 → 4658 (sibling of 5448, NOT a subtype of it)
      const spec = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 1146',
        [intendedRel],
      );
      expect(spec.length).toBe(1);
      expect(Number(spec[0].rh_object_uid)).toBe(BINARY_INDIVIDUAL_REL);
      expect(String(spec[0].lh_object_name)).toBe(INTENDED_REL_NAME);
      expect(String(spec[0].partial_definition)).toBe(INTENDED_REL_DEFINITION);
      expect(String(spec[0].full_definition)).toBe(INTENDED_REL_DEFINITION);
      // vocabulary home, not the harness's arbitrary fixture collection
      expect(Number(spec[0].collection_uid)).toBe(mintCollectionUid);

      // role-1 4731 → 5450 adopter of state (reused verbatim from 5448)
      const r1 = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 4731',
        [intendedRel],
      );
      expect(r1.length).toBe(1);
      expect(Number(r1[0].rh_object_uid)).toBe(ADOPTER_OF_STATE_ROLE);

      // role-2 4733 → 5114 objective (NOT 5451 adopted state)
      const r2 = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = 4733',
        [intendedRel],
      );
      expect(r2.length).toBe(1);
      expect(Number(r2[0].rh_object_uid)).toBe(OBJECTIVE_ROLE);
      expect(Number(r2[0].rh_object_uid)).not.toBe(ADOPTED_STATE_ROLE);

      // the #841 closest-first walk resolves both roles ON the new kind
      const roles = await gellishBaseService.getRequiredRoles(intendedRel);
      expect(Number(roles.role1?.uid)).toBe(ADOPTER_OF_STATE_ROLE);
      expect(Number(roles.role1?.definedOn)).toBe(intendedRel);
      expect(Number(roles.role2?.uid)).toBe(OBJECTIVE_ROLE);
      expect(Number(roles.role2?.definedOn)).toBe(intendedRel);
    },
  );

  itIfReady(
    'mint is idempotent: re-running the lookup-first mint resolves the same UID and creates nothing',
    async () => {
      const again = await ensureIntendedRel();
      expect(again).toBe(intendedRel);
      const rows = await queryFacts(
        'rel_type_uid = 1146 AND lh_object_name = $1 AND rh_object_uid = $2',
        [INTENDED_REL_NAME, BINARY_INDIVIDUAL_REL],
      );
      expect(rows.length).toBe(1);
    },
  );

  // ==================================================================
  // Authoring / registry
  // ==================================================================

  itIfReady('authors both methods on 790123, exactly once each', async () => {
    for (const spec of buildMethodSpecs(intendedRel)) {
      const def = await registry.lookup(STATE_KIND_UID, spec.name);
      expect(def).toBeTruthy();
      expect(def!.definition).toBe(spec.dsl);
      const rows = await queryFacts(
        `rel_type_uid = 1225 AND lh_object_name = $1 AND rh_object_name = 'Relica method definition'`,
        [spec.name],
      );
      expect(rows.length).toBe(1);
      const wiring = await queryFacts(
        'rel_type_uid = 2069 AND lh_object_uid = $1 AND rh_object_name = $2',
        [STATE_KIND_UID, spec.name],
      );
      expect(wiring.length).toBe(1);
    }
  });

  itIfReady(
    'ensureMethod is idempotent (re-run authors nothing new)',
    async () => {
      for (const spec of buildMethodSpecs(intendedRel)) {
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
  // getIntendedSubject — empty before any set
  // ==================================================================

  itIfReady(
    'getIntendedSubject is empty before any subject is set',
    async () => {
      expect(await subjectsOf(goalUid)).toEqual([]);
    },
  );

  // ==================================================================
  // setIntendedSubject — write adopter-first, no 5448, round-trip
  // ==================================================================

  itIfReady(
    'setIntendedSubject writes `subject > rel > goal` (adopter-first), asserts NO 5448 occupancy, returns the subject',
    async () => {
      const r = await invokeOn(goalUid, 'setIntendedSubject', {
        subjectUid,
      });
      expect(Number(r.returnMap?.subject)).toBe(subjectUid);
      expect((r.createdFacts ?? []).length).toBe(1);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.length).toBe(1);
      expect(Number(rows[0].lh_object_uid)).toBe(subjectUid);
      expect(Number(rows[0].rel_type_uid)).toBe(intendedRel);
      expect(Number(rows[0].rh_object_uid)).toBe(goalUid);

      // goal-first orientation never written
      const reversed = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [goalUid, intendedRel],
      );
      expect(reversed.length).toBe(0);

      // the subject is NOT asserted to be in the goal state
      const occupancy = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [subjectUid, BEING_IN_STATE_REL],
      );
      expect(occupancy.length).toBe(0);

      expect(await subjectsOf(goalUid)).toEqual([subjectUid]);
    },
    60000,
  );

  itIfReady(
    'setIntendedSubject is duplicate-safe: re-linking the same subject is a no-op',
    async () => {
      const r = await invokeOn(goalUid, 'setIntendedSubject', {
        subjectUid,
      });
      expect(Number(r.returnMap?.subject)).toBe(subjectUid);
      expect(r.createdFacts ?? []).toEqual([]);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.length).toBe(1);
      expect(await subjectsOf(goalUid)).toEqual([subjectUid]);
    },
  );

  itIfReady(
    'setIntendedSubject accumulates: a second subject adds a second fact and the reader returns both',
    async () => {
      const r = await invokeOn(goalUid, 'setIntendedSubject', {
        subjectUid: subject2Uid,
      });
      expect(Number(r.returnMap?.subject)).toBe(subject2Uid);
      expect((r.createdFacts ?? []).length).toBe(1);

      const rows = await intendedFactsOf(goalUid);
      expect(rows.map((x) => Number(x.lh_object_uid)).sort()).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
    },
  );

  // ==================================================================
  // Non-interference — intended (new rel) ⊥ actual (5448) siblings
  // ==================================================================

  itIfReady(
    'intended-subject and actual-occupancy facts coexist without cross-talk (sibling ⊥ 5448)',
    async () => {
      // subject2 ACTUALLY occupies a different state, and — to make the sweep
      // detectable — ALSO actually occupies the goal state (goal achieved)
      await insertFact(
        subject2Uid,
        uniqueName('Gutter'),
        BEING_IN_STATE_REL,
        'being in state',
        actualStateUid,
        uniqueName('GutterCloggedState'),
      );
      await insertFact(
        subjectUid,
        uniqueName('Roof'),
        BEING_IN_STATE_REL,
        'being in state',
        goalUid,
        uniqueName('RoofFixedGoal'),
      );

      // getIntendedSubject: exact =rel — unchanged by the 5448 rows (no
      // duplication of `subject`, no leak of anything via the 4658 cone)
      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
      expect(await subjectsOf(actualStateUid)).toEqual([]);

      // state-side reader (bare 5448 cone on 730044): the intended link is
      // NOT an occupancy — subject2 is current in actualState only, never in
      // the goal it merely intends; subject is current in the goal ONLY
      // because of its 5448 row
      const s2 = await invokeOn(subject2Uid, 'getCurrentStates');
      const s2States = (s2.returnMap?.currentStates ?? []).map(Number);
      expect(s2States).toContain(actualStateUid);
      expect(s2States).not.toContain(goalUid);

      const s1 = await invokeOn(subjectUid, 'getCurrentStates');
      const s1States = (s1.returnMap?.currentStates ?? []).map(Number);
      expect(s1States).toEqual([goalUid]);

      // and at the SQL level the exact 5448 rows never carry the new rel
      const s1Occ = await queryFacts(
        'lh_object_uid = $1 AND rel_type_uid = $2',
        [subjectUid, BEING_IN_STATE_REL],
      );
      expect(s1Occ.length).toBe(1);
      expect(Number(s1Occ[0].rh_object_uid)).toBe(goalUid);
    },
    60000,
  );

  // ==================================================================
  // Dual-kind dispatch — single 790123 wiring serves both lineages
  // ==================================================================

  itIfReady(
    'single 790123 wiring dispatches on an occurrence-classified individual too',
    async () => {
      expect(await subjectsOf(occGoalUid)).toEqual([]);

      const r = await invokeOn(occGoalUid, 'setIntendedSubject', {
        subjectUid,
      });
      expect(Number(r.returnMap?.subject)).toBe(subjectUid);
      expect((r.createdFacts ?? []).length).toBe(1);

      expect(await subjectsOf(occGoalUid)).toEqual([subjectUid]);
      // the state-classified goal's subjects are untouched
      expect(await subjectsOf(goalUid)).toEqual(
        [subjectUid, subject2Uid].sort(),
      );
    },
    60000,
  );
});
