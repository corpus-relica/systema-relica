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
 * End-to-end tests for defineRelationKind envelope method (#851).
 *
 * defineRelationKind(name, supertypeUid, role1Uid?, role2Uid?, definition?)
 * — kind-targeted (isStatic → 1727-wired) on the relation root 2850. Creates
 * a relation kind (1146 > supertypeUid, createKind semantics incl. definition
 * text) plus optional 4731 (requires role-1 as a) / 4733 (requires role-2 as a)
 * wiring in one move.
 *
 * Verifies:
 *   1. Method is 1727-wired to 2850 and dispatches when invoked on the root
 *   2. Both-roles variant: 1146 + 4731 + 4733 facts created atomically;
 *      returnMap = { newKind (first), role1Fact, role2Fact };
 *      GellishBaseService.getRequiredRoles (#841) resolves both roles
 *   3. One-role variant (role2 only — the involvement-subtype shape, #821):
 *      only 4733 created; role-1 inherits from the parent (4767's 4773
 *      'involver') on the closest-first 1146 walk
 *   4. No-roles variant: plain createKind equivalence (single 1146 fact),
 *      dispatched from a dynamically created relation kind entity (inherited
 *      kind-targeted dispatch)
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */

const METHOD_NAME = 'defineRelationKind';

const RELATION_ROOT_UID = 2850;
const ROLE_ROOT_UID = 160170;
const INVOLVEMENT_REL_UID = 4767; // involvement in an occurrence
const INVOLVER_ROLE_UID = 4773; // role-1 declared on 4767
const SPECIALIZATION_REL = 1146;
const REQUIRED_ROLE1_REL = 4731;
const REQUIRED_ROLE2_REL = 4733;
const STATIC_METHOD_WIRING_REL = 1727;

const METHOD_DSL = [
  'let $newKind = new($name)',
  'let $supertypeRef = $supertypeUid.$supertypeName',
  'let $role1Ref = $role1Uid.$role1Name?',
  'let $role2Ref = $role2Uid.$role2Name?',
  '$newKind > 1146 > $supertypeRef [definition=$definition]',
  'if: $role1Uid exists',
  '  let $role1Fact = $newKind > 4731 > $role1Ref',
  'if: $role2Uid exists',
  '  let $role2Fact = $newKind > 4733 > $role2Ref',
  'return:',
  '  newKind: $newKind',
  '  role1Fact: $role1Fact',
  '  role2Fact: $role2Fact',
].join('\n');

const METHOD_PARAMS = [
  {
    name: 'name',
    type: 'string',
    required: true,
    description: 'Name of the new relation kind',
  },
  {
    name: 'supertypeUid',
    type: 'number',
    required: true,
    description:
      'UID of the supertype relation kind — must be the relation root (2850) or a subtype of it (documented constraint, not enforced at runtime)',
  },
  {
    name: 'role1Uid',
    type: 'number',
    required: false,
    description:
      'UID of the required role-1 kind (wired via 4731). Must be a subtype of role (160170); declare the GENERAL role — specificity comes from relation subtyping, filler classification, or per-fact role slots (documented constraint, not enforced at runtime)',
  },
  {
    name: 'role2Uid',
    type: 'number',
    required: false,
    description:
      'UID of the required role-2 kind (wired via 4733). Must be a subtype of role (160170); declare the GENERAL role (documented constraint, not enforced at runtime)',
  },
  {
    name: 'definition',
    type: 'string',
    required: false,
    description:
      'Definition text stored on the 1146 specialization fact (partial_definition/full_definition), matching createKind semantics',
  },
] as any[];

const METHOD_RETURNS = [
  {
    key: 'newKind',
    description:
      'The created relation kind entity (first entry — this is what non-destructured callers capture)',
  },
  {
    key: 'role1Fact',
    description:
      'Fact UID of the 4731 role-1 requirement (present only when role1Uid was provided)',
  },
  {
    key: 'role2Fact',
    description:
      'Fact UID of the 4733 role-2 requirement (present only when role2Uid was provided)',
  },
] as any[];

const METHOD_DESCRIPTION =
  'Create a new relation kind under the relation root (2850) and wire its required roles in one move: ' +
  '1146 specialization to supertypeUid (with optional definition text) plus optional 4731 (requires role-1 as a) ' +
  'and 4733 (requires role-2 as a) facts. Declare roles GENERAL — specificity comes from relation subtyping, ' +
  'filler classification, or per-fact role slots; do not point 4731/4733 at over-specific roles. ' +
  'NOTE: involvement subtypes (under 4767) declare their PLAYER role on role-2 (4733) and inherit the occurrence ' +
  'role-1 from the parent — the runtime stores involvement facts as occurrence > rel > player (#821). ' +
  'Required roles resolve independently on the 1146 walk (closest-first), so omitted roles inherit from the ' +
  'nearest ancestor that declares them. Dedupe is the caller’s responsibility (matching createKind): ' +
  'calling twice with the same name creates a second kind.';

describe('defineRelationKind envelope method — E2E (#851)', () => {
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

  let collectionUid: number;
  let roleKind1Uid: number;
  let roleKind2Uid: number;
  let relationRootLineage: number[] = [];

  // Kind created by the both-roles test, reused by the no-roles test to
  // prove inherited kind-targeted dispatch from a dynamic relation kind.
  let bothRolesKindUid: number | undefined;

  const createdEntityUids: number[] = [];
  const createdFactUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_defRelKind_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const unwrap = (result: any) => result?.raw ?? result;

  const queryFacts = async (where: string, params: any[]): Promise<any[]> => {
    const res = await pgPool.query(`SELECT * FROM facts WHERE ${where}`, params);
    return res.rows;
  };

  /** Provision a fresh kind under a seed parent (1146) and warm its lineage cache. */
  const createKindFixture = async (
    parentUid: number,
    parentName: string,
    name: string,
  ): Promise<number> => {
    const entityUid = (await uidService.reserveEntityUID(1))[0];
    const factUid = (await uidService.reserveFactUID(1))[0];

    await pgPool.query(
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid, rel_type_name, rh_object_uid, rh_object_name, collection_uid)
       VALUES ($1, $2, $3, 1146, 'is a specialization of', $4, $5, $6)`,
      [factUid, entityUid, name, parentUid, parentName, collectionUid],
    );
    await redis.sadd(`rlc:entity:${entityUid}:facts`, String(factUid));

    const parentLineage = await cacheService.lineageOf(parentUid);
    await cacheService.addToEntityLineageCache(entityUid, [
      entityUid,
      ...parentLineage,
    ]);

    createdFactUids.push(factUid);
    createdEntityUids.push(entityUid);
    return entityUid;
  };

  /**
   * Track a kind created via defineRelationKind for afterAll cleanup.
   *
   * No manual lineage warming here: submitBinaryFacts → CacheService.appendFact
   * already writes the lineage cache for every 1146 fact (via calculateLineage),
   * in canonical closest-first order since the DEL+RPUSH fix that ships with
   * this spec (#851). Double-writing from the test would only mask that path.
   */
  const trackCreatedKind = (kindUid: number) => {
    createdEntityUids.push(kindUid);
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

      // Dispatch on 2850 walks its cached lineage — bail if the seed cache is cold.
      relationRootLineage = await cacheService.lineageOf(RELATION_ROOT_UID);
      const roleRootLineage = await cacheService.lineageOf(ROLE_ROOT_UID);
      const involvementLineage = await cacheService.lineageOf(INVOLVEMENT_REL_UID);
      if (
        relationRootLineage.length === 0 ||
        roleRootLineage.length === 0 ||
        involvementLineage.length === 0
      ) {
        console.warn('Skipping E2E: relation/role/involvement lineage not in Redis cache.');
        return;
      }

      // Define the method — guarded lookup first (defineMethod does NOT dedupe).
      // Left defined after the run (deliverable of #851). If a prior run left an
      // older body behind, refresh it so the test always exercises the current DSL.
      const existing = await registry.lookup(RELATION_ROOT_UID, METHOD_NAME);
      if (!existing) {
        await authorService.defineMethod(
          METHOD_NAME,
          RELATION_ROOT_UID,
          METHOD_PARAMS,
          METHOD_DSL,
          METHOD_RETURNS,
          METHOD_DESCRIPTION,
          true, // isStatic → 1727 wiring (kind-targeted, per #851)
        );
      } else if (existing.definition !== METHOD_DSL) {
        await authorService.updateDefinition(existing.entityUid!, {
          dsl: METHOD_DSL,
          params: METHOD_PARAMS,
          returns: METHOD_RETURNS,
          description: METHOD_DESCRIPTION,
        });
      }

      // Fixture: two fresh role kinds under the role root (160170)
      roleKind1Uid = await createKindFixture(
        ROLE_ROOT_UID,
        'role',
        uniqueName('TestRole1'),
      );
      roleKind2Uid = await createKindFixture(
        ROLE_ROOT_UID,
        'role',
        uniqueName('TestRole2'),
      );

      servicesReady = true;
    } catch (err) {
      console.warn('Skipping E2E: service construction failed.', (err as Error).message);
    }
  }, 30000);

  afterAll(async () => {
    // NOTE: the defineRelationKind method definition + its 1727 wiring are
    // intentionally LEFT in the graph — they are the deliverable of #851.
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
  }, 15000);

  it('is 1727-wired (kind-targeted) to the relation root 2850', async () => {
    if (!servicesReady) return;

    const wiringRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_name = $3',
      [RELATION_ROOT_UID, STATIC_METHOD_WIRING_REL, METHOD_NAME],
    );
    expect(wiringRows).toHaveLength(1);

    const found = await registry.lookup(RELATION_ROOT_UID, METHOD_NAME);
    expect(found).toBeDefined();
    expect(found!.definition).toBe(METHOD_DSL);
  });

  it('both-roles variant: creates 1146 + 4731 + 4733 atomically, returnMap keyed newKind-first, getRequiredRoles sees both', async () => {
    if (!servicesReady) return;

    const kindName = uniqueName('WorksOn');
    const definitionText =
      'A relation indicating that the role-1 player works on the role-2 filler';

    const result: any = await runtime.invoke(
      RELATION_ROOT_UID,
      METHOD_NAME,
      {
        name: kindName,
        supertypeUid: RELATION_ROOT_UID,
        role1Uid: roleKind1Uid,
        role2Uid: roleKind2Uid,
        definition: definitionText,
      },
      [collectionUid],
    );
    const raw = unwrap(result);
    createdFactUids.push(...raw.createdFacts);

    // Exactly three facts: 1146 + 4731 + 4733
    expect(raw.createdFacts).toHaveLength(3);

    // returnMap: newKind FIRST (non-destructured callers capture the first entry)
    expect(raw.returnMap).toBeDefined();
    expect(Object.keys(raw.returnMap)[0]).toBe('newKind');
    const newKindUid = raw.returnMap.newKind;
    expect(typeof newKindUid).toBe('number');
    trackCreatedKind(newKindUid);
    bothRolesKindUid = newKindUid;

    // 1146 specialization with createKind-style definition text
    const specRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [newKindUid, SPECIALIZATION_REL, RELATION_ROOT_UID],
    );
    expect(specRows).toHaveLength(1);
    expect(specRows[0].lh_object_name).toBe(kindName);
    expect(specRows[0].partial_definition).toBe(definitionText);
    expect(specRows[0].full_definition).toBe(definitionText);

    // 4731 role-1 wiring, fact UID surfaced in returnMap
    const role1Rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [newKindUid, REQUIRED_ROLE1_REL, roleKind1Uid],
    );
    expect(role1Rows).toHaveLength(1);
    expect(raw.returnMap.role1Fact).toBe(Number(role1Rows[0].fact_uid));

    // 4733 role-2 wiring, fact UID surfaced in returnMap
    const role2Rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [newKindUid, REQUIRED_ROLE2_REL, roleKind2Uid],
    );
    expect(role2Rows).toHaveLength(1);
    expect(raw.returnMap.role2Fact).toBe(Number(role2Rows[0].fact_uid));

    // #841 resolution sees roles declared via this method
    const roles = await gellishBaseService.getRequiredRoles(newKindUid);
    expect(roles.role1).toBeDefined();
    expect(Number(roles.role1!.uid)).toBe(roleKind1Uid);
    expect(Number(roles.role1!.definedOn)).toBe(newKindUid);
    expect(roles.role2).toBeDefined();
    expect(Number(roles.role2!.uid)).toBe(roleKind2Uid);
    expect(Number(roles.role2!.definedOn)).toBe(newKindUid);
  });

  it('role2-only variant (involvement-subtype shape, #821): only 4733 created, role-1 inherited from 4767', async () => {
    if (!servicesReady) return;

    const kindName = uniqueName('IsCookIn');

    const result: any = await runtime.invoke(
      RELATION_ROOT_UID,
      METHOD_NAME,
      {
        name: kindName,
        supertypeUid: INVOLVEMENT_REL_UID,
        role2Uid: roleKind2Uid,
      },
      [collectionUid],
    );
    const raw = unwrap(result);
    createdFactUids.push(...raw.createdFacts);

    // Exactly two facts: 1146 + 4733 (no 4731)
    expect(raw.createdFacts).toHaveLength(2);

    const newKindUid = raw.returnMap.newKind;
    expect(typeof newKindUid).toBe('number');
    trackCreatedKind(newKindUid);

    // Skipped role slot: no 4731 fact, no role1Fact key in returnMap
    const role1Rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2',
      [newKindUid, REQUIRED_ROLE1_REL],
    );
    expect(role1Rows).toHaveLength(0);
    expect(raw.returnMap.role1Fact).toBeUndefined();

    // Player role declared on role-2 (4733)
    const role2Rows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [newKindUid, REQUIRED_ROLE2_REL, roleKind2Uid],
    );
    expect(role2Rows).toHaveLength(1);
    expect(raw.returnMap.role2Fact).toBe(Number(role2Rows[0].fact_uid));

    // Closest-first independent resolution (#841/#821): role-2 from this kind,
    // role-1 inherited from the parent involvement relation (4767 → 4773 'involver')
    const roles = await gellishBaseService.getRequiredRoles(newKindUid);
    expect(roles.role2).toBeDefined();
    expect(Number(roles.role2!.uid)).toBe(roleKind2Uid);
    expect(Number(roles.role2!.definedOn)).toBe(newKindUid);
    expect(roles.role1).toBeDefined();
    expect(Number(roles.role1!.uid)).toBe(INVOLVER_ROLE_UID);
    expect(Number(roles.role1!.definedOn)).toBe(INVOLVEMENT_REL_UID);
  });

  it('no-roles variant: plain createKind equivalence, dispatched from a dynamic relation kind entity', async () => {
    if (!servicesReady) return;
    if (bothRolesKindUid === undefined) return;

    const kindName = uniqueName('WorksOnSubtype');

    // Invoke ON the relation kind created earlier — kind-targeted dispatch
    // resolves defineRelationKind by walking the 1146 chain up to 2850.
    const result: any = await runtime.invoke(
      bothRolesKindUid,
      METHOD_NAME,
      {
        name: kindName,
        supertypeUid: bothRolesKindUid,
      },
      [collectionUid],
    );
    const raw = unwrap(result);
    createdFactUids.push(...raw.createdFacts);

    // Exactly one fact: the 1146 specialization
    expect(raw.createdFacts).toHaveLength(1);

    // returnMap contains ONLY newKind — no role fact keys
    expect(Object.keys(raw.returnMap)).toEqual(['newKind']);
    const newKindUid = raw.returnMap.newKind;
    expect(typeof newKindUid).toBe('number');
    trackCreatedKind(newKindUid);

    const specRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = $2 AND rh_object_uid = $3',
      [newKindUid, SPECIALIZATION_REL, bothRolesKindUid],
    );
    expect(specRows).toHaveLength(1);
    expect(specRows[0].lh_object_name).toBe(kindName);
    // No definition param → no definition text stamped (column defaults to ''/null)
    expect(specRows[0].partial_definition ?? '').toBe('');

    // No role wiring facts on the new kind
    const roleRows = await queryFacts(
      'lh_object_uid = $1 AND rel_type_uid = ANY($2::bigint[])',
      [newKindUid, [REQUIRED_ROLE1_REL, REQUIRED_ROLE2_REL]],
    );
    expect(roleRows).toHaveLength(0);
  });
});
