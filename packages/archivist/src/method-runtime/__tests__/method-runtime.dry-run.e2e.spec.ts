import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { TestMethodRegistry } from './test-method-registry';
import { MethodRuntimeService } from '../method-runtime.service';
import { MethodDefinition } from '../method-runtime.types';
import { MethodInterpreterService } from '../dsl/method-interpreter.service';
import { ResolvedResult } from '../resolution/resolution.types';
import { TypeDetectorService } from '../resolution/type-detector';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { FactService } from '../../fact/fact.service';
import { ConceptService } from '../../concept/concept.service';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { UIDService } from '../../uid/uid.service';

/**
 * #1046 regression: a method dry-run leaves Postgres and Redis exactly as it
 * found them, whatever the method does: deprecate:, delete:, a nested
 * invoke: that deprecates, creating a kind, or throwing partway.
 *
 * Real runtime, interpreter, FactService, ConceptService and CacheService
 * against live PostgreSQL and Redis (same harness as
 * method-runtime.invoke.e2e.spec.ts). The test caller owns its collection
 * (defaultCollectionId = collectionUid), as delete scope requires (#1045).
 *
 * Requires running databases:
 *   - PostgreSQL on localhost:5432 (postgres/password)
 *   - Redis on localhost:6379 (password: redis)
 */
describe('MethodRuntimeService.dryRunInvoke — E2E (#1046)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let runtime: MethodRuntimeService;
  let registry: TestMethodRegistry;
  let servicesReady = false;

  const PHYSICAL_OBJECT_UID = 730044;
  const CONNECTION_REL = 1487;
  let collectionUid: number;

  // Fixture: two individuals a and b, each classified, linked a > 1487 > b.
  let aUid: number;
  let bUid: number;
  let classBFact: number;
  let linkFact: number;

  const seededEntityUids: number[] = [];

  const uniqueName = (prefix: string) =>
    `${prefix}_dryrun_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const define = (name: string, definition: string) =>
    registry.register({
      name,
      kindUid: PHYSICAL_OBJECT_UID,
      params: [],
      definition,
    } as MethodDefinition);

  const invokeFor = (name: string, params: Record<string, unknown>) =>
    runtime.invoke(
      PHYSICAL_OBJECT_UID,
      name,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  const dryRun = (
    name: string,
    params: Record<string, unknown>,
    dslOverride?: string,
  ) =>
    runtime.dryRunInvoke(
      PHYSICAL_OBJECT_UID,
      name,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
      dslOverride,
    );

  const factExists = async (factUid: number) =>
    (await pgPool.query('SELECT 1 FROM facts WHERE fact_uid = $1', [factUid]))
      .rows.length === 1;

  const factsNamed = async (name: string) =>
    (
      await pgPool.query(
        'SELECT fact_uid FROM facts WHERE lh_object_name = $1 OR rh_object_name = $1',
        [name],
      )
    ).rows.length;

  /** Seed a linked pair for real, through the same write path as the app. */
  const seedPair = async () => {
    const aName = uniqueName('A');
    const bName = uniqueName('B');
    const result: any = await invokeFor('e2e_dry_seed', { aName, bName });
    const map = result.raw.returnMap;
    seededEntityUids.push(Number(map.a), Number(map.b));
    return {
      a: Number(map.a),
      b: Number(map.b),
      classB: Number(map.classB),
      link: Number(map.link),
    };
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
      await redis.connect();
      await redis.ping();
    } catch (err) {
      console.warn(
        'Skipping E2E: databases unavailable.',
        (err as Error).message,
      );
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
      graphService = new GraphServicePg(new ConfigService());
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

      const uidService = new UIDService(graphService);
      await uidService.onModuleInit();

      const conceptService = new ConceptService(
        graphService,
        cacheService,
        gellishBaseService,
      );
      const factService = new FactService(
        graphService,
        gellishBaseService,
        cacheService,
        conceptService,
        uidService,
        { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
        { executeQuery: jest.fn() } as any,
      );

      const interpreter = new MethodInterpreterService({
        execute: jest.fn().mockResolvedValue({
          facts: [],
          groundingFacts: [],
          vars: [],
          totalCount: 0,
        }),
      } as any);
      registry = new TestMethodRegistry();

      const passthroughResolution = {
        resolve: async (raw: any): Promise<ResolvedResult> => ({
          type: 'passthrough',
          raw,
        }),
      };

      runtime = new MethodRuntimeService(
        registry as any,
        interpreter,
        factService,
        gellishBaseService,
        cacheService,
        conceptService,
        graphService,
        passthroughResolution as any,
        new TypeDetectorService(graphService, cacheService),
      );

      define(
        'e2e_dry_seed',
        `let $kindRef = $entityUid.$entityName
let $a = new($aName)
let $b = new($bName)
let $classA = $a > 1225 > $kindRef
let $classB = $b > 1225 > $kindRef
let $link = $a > ${CONNECTION_REL} > $b
return:
  a: $a
  b: $b
  classB: $classB
  link: $link`,
      );
      define('e2e_dry_deprecate', 'deprecate: $factUid');
      define('e2e_dry_delete', 'delete: $target');
      define(
        'e2e_dry_nested_deprecate',
        `let $self = $entityUid.$entityName
invoke: e2e_dry_deprecate($self, factUid=$factUid)`,
      );
      define(
        'e2e_dry_create_kind',
        `let $supertype = $entityUid.$entityName
let $newKind = new($kindName)
$newKind > 1146 > $supertype
return $newKind`,
      );
      define(
        'e2e_dry_write_then_throw',
        `let $kindRef = $entityUid.$entityName
let $x = new($xName)
$x > 1225 > $kindRef
deprecate: $missingFact`,
      );
      define(
        'e2e_dry_noop',
        `let $self = $entityUid.$entityName
return $self`,
      );

      ({
        a: aUid,
        b: bUid,
        classB: classBFact,
        link: linkFact,
      } = await seedPair());
      servicesReady = true;
    } catch (err) {
      console.warn(
        'Skipping E2E: service construction failed.',
        (err as Error).message,
      );
    }
  }, 30000);

  afterAll(async () => {
    for (const uid of seededEntityUids) {
      try {
        await pgPool.query(
          'DELETE FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1',
          [uid],
        );
        await redis.del(
          `rlc:entity:${uid}:facts`,
          `rlc:entity:${uid}:lineage`,
          `rlc:entity:${uid}:subtypes`,
        );
      } catch {
        /* ignore */
      }
    }
    try {
      await graphService?.onModuleDestroy();
    } catch {
      /* ignore */
    }
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it('deprecate: leaves the fact and its cache entries, and reports the full row', async () => {
    if (!servicesReady) return;

    const result = await dryRun('e2e_dry_deprecate', { factUid: linkFact });

    expect(await factExists(linkFact)).toBe(true);
    expect(
      await redis.sismember(`rlc:entity:${aUid}:facts`, String(linkFact)),
    ).toBe(1);
    expect(
      await redis.sismember(`rlc:entity:${bUid}:facts`, String(linkFact)),
    ).toBe(1);
    expect(result.wouldDelete).toHaveLength(1);
    expect(result.wouldDelete[0]).toMatchObject({
      fact_uid: linkFact,
      lh_object_uid: aUid,
      rel_type_uid: CONNECTION_REL,
      rh_object_uid: bUid,
    });
  }, 15000);

  it('delete: leaves every fact of the entity', async () => {
    if (!servicesReady) return;

    const result = await dryRun('e2e_dry_delete', { target: bUid });

    expect(await factExists(classBFact)).toBe(true);
    expect(await factExists(linkFact)).toBe(true);
    expect(
      result.wouldDelete.map((row) => Number(row.fact_uid)).sort(),
    ).toEqual([classBFact, linkFact].sort());
  }, 15000);

  it('a deprecate: reached through a nested invoke: leaves the fact', async () => {
    if (!servicesReady) return;

    const result = await dryRun('e2e_dry_nested_deprecate', {
      factUid: linkFact,
    });

    expect(await factExists(linkFact)).toBe(true);
    expect(result.wouldDelete).toEqual([
      expect.objectContaining({ fact_uid: linkFact }),
    ]);
  }, 15000);

  it('creating a kind leaves no row and no lineage/subtypes trace', async () => {
    if (!servicesReady) return;
    const kindName = uniqueName('Kind');
    const ancestors = await cacheService.lineageOf(PHYSICAL_OBJECT_UID);

    const result = await dryRun('e2e_dry_create_kind', { kindName });

    expect(result.wouldCreate).toHaveLength(1);
    const newKind = Number(result.wouldCreate[0].lh_object_uid);
    expect(Number(result.wouldCreate[0].rel_type_uid)).toBe(1146);

    expect(await factsNamed(kindName)).toBe(0);
    expect(await redis.exists(`rlc:entity:${newKind}:lineage`)).toBe(0);
    expect(await redis.exists(`rlc:entity:${newKind}:facts`)).toBe(0);
    for (const ancestor of [PHYSICAL_OBJECT_UID, ...ancestors]) {
      expect(
        await redis.sismember(
          `rlc:entity:${ancestor}:subtypes`,
          String(newKind),
        ),
      ).toBe(0);
    }
  }, 15000);

  it('a method that throws after writing leaves nothing behind', async () => {
    if (!servicesReady) return;
    const xName = uniqueName('X');

    await expect(
      dryRun('e2e_dry_write_then_throw', { xName, missingFact: 1 }),
    ).rejects.toThrow('not found for deprecation');

    expect(await factsNamed(xName)).toBe(0);
  }, 15000);

  it('known limit until #1047: a kind created in the same dry run cannot be dispatched on', async () => {
    if (!servicesReady) return;
    const kindName = uniqueName('KindThenInvoke');

    // In a real run appendFact caches the new kind's lineage, so the invoke
    // finds e2e_dry_noop via 730044. A dry run skips cache writes, so the
    // lineage is empty and dispatch fails. #1047's per-run overlay should
    // turn this into a pass.
    await expect(
      dryRun(
        'e2e_dry_draft',
        { kindName },
        `let $supertype = $entityUid.$entityName
let $newKind = new($kindName)
$newKind > 1146 > $supertype
invoke: e2e_dry_noop($newKind)`,
      ),
    ).rejects.toThrow();

    expect(await factsNamed(kindName)).toBe(0);
  }, 15000);

  it('a real invoke of the same deprecate method still deletes', async () => {
    if (!servicesReady) return;
    const pair = await seedPair();

    await invokeFor('e2e_dry_deprecate', { factUid: pair.link });

    expect(await factExists(pair.link)).toBe(false);
  }, 15000);
});
