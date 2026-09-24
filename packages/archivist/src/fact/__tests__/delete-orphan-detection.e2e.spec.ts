import { Pool } from 'pg';
import Redis from 'ioredis';
import { ConfigService } from '@nestjs/config';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { FactService } from '../fact.service';
import { CacheService } from '../../cache/cache.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { LinearizationService } from '../../linearization/linearization.service';
import { UIDService } from '../../uid/uid.service';
import { ConceptService } from '../../concept/concept.service';
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from '../../../test/e2e/harness';

/**
 * #1044: whether an entity is left without facts is answered by Postgres,
 * not by a per-entity Redis set of fact UIDs. The set covered about 1% of
 * entities, so deleting the one runtime fact on a seeded kind looked like
 * deleting the kind's last fact and wiped its lineage and subtypes (#1042).
 */
describe('fact delete orphan detection — E2E (#1044)', () => {
  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let cacheService: CacheService;
  let factService: FactService;
  let conceptService: ConceptService;

  const uniqueName = (prefix: string) =>
    `${prefix}_orphan_e2e_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const factCount = async (uid: number): Promise<number> => {
    const { rows } = await pgPool.query(
      'SELECT count(*)::int AS n FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1',
      [uid],
    );
    return rows[0].n;
  };

  /** A seeded kind with cached lineage and subtypes and no instances. */
  const seededKind = async (): Promise<{ uid: number; name: string }> => {
    const { rows } = await pgPool.query(`
      SELECT k.lh_object_uid AS uid, k.lh_object_name AS name
      FROM facts k
      WHERE k.rel_type_uid = 1146
        AND EXISTS (SELECT 1 FROM facts c WHERE c.rel_type_uid = 1146 AND c.rh_object_uid = k.lh_object_uid)
        AND NOT EXISTS (SELECT 1 FROM facts i WHERE i.rel_type_uid = 1225 AND i.rh_object_uid = k.lh_object_uid)
      ORDER BY k.fact_uid
      LIMIT 200`);
    for (const row of rows) {
      const uid = Number(row.uid);
      const [lineage, subtypes] = await Promise.all([
        redis.exists(`rlc:entity:${uid}:lineage`),
        redis.exists(`rlc:entity:${uid}:subtypes`),
      ]);
      if (lineage && subtypes) return { uid, name: row.name };
    }
    throw new Error('no seeded kind with cached lineage and subtypes');
  };

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();

    graphService = new GraphServicePg(new ConfigService());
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

    factService = new FactService(
      graphService,
      gellishBaseService,
      cacheService,
      { deleteEntity: jest.fn() } as any,
      uidService,
      { canPlayRoleP: jest.fn().mockResolvedValue(true) } as any,
      { executeQuery: jest.fn() } as any,
    );
    conceptService = new ConceptService(
      graphService,
      cacheService,
      gellishBaseService,
    );
  }, 15000);

  afterAll(async () => {
    await (graphService as any)?.pgPool?.end?.();
    redis?.disconnect();
    await pgPool?.end();
  });

  afterEach(() => jest.restoreAllMocks());

  it('keeps a seeded kind’s lineage and subtypes when its only runtime fact is deleted (#1042)', async () => {
    const kind = await seededKind();
    const lineageBefore = await cacheService.lineageOf(kind.uid);
    const subtypesBefore = await cacheService.allDescendantsOf(kind.uid);
    expect(lineageBefore.length).toBeGreaterThan(1);
    expect(subtypesBefore.length).toBeGreaterThan(0);

    const individual = await mintIndividual(factService, {
      name: uniqueName('Instance'),
      kindUid: kind.uid,
      kindName: kind.name,
    });
    const result = await factService.deleteFact(individual.factUid, null);

    expect(result).toMatchObject({ result: 'success' });
    expect(await cacheService.lineageOf(kind.uid)).toEqual(lineageBefore);
    expect((await cacheService.allDescendantsOf(kind.uid)).sort()).toEqual(
      [...subtypesBefore].sort(),
    );
  });

  it('clears the caches of an entity whose last fact is deleted, and only that entity', async () => {
    const kind = await mintKind(factService, {
      name: uniqueName('Kind'),
      parentUid: 730044,
      parentName: 'physical object',
    });
    const individual = await mintIndividual(factService, {
      name: uniqueName('Instance'),
      kindUid: kind.uid,
    });
    const removeEntity = jest.spyOn(cacheService, 'removeEntity');

    await factService.deleteFact(individual.factUid, null);

    expect(await factCount(individual.uid)).toBe(0);
    expect(removeEntity.mock.calls.map(([uid]) => Number(uid))).toEqual([
      individual.uid,
    ]);
    expect(await cacheService.lineageOf(kind.uid)).toContain(730044);
  });

  it('deletes every fact of an entity from Postgres without any facts cache', async () => {
    const kind = await mintKind(factService, {
      name: uniqueName('Kind'),
      parentUid: 730044,
      parentName: 'physical object',
    });
    const individuals = await Promise.all(
      [1, 2, 3].map((n) =>
        mintIndividual(factService, {
          name: uniqueName(`Instance${n}`),
          kindUid: kind.uid,
        }),
      ),
    );
    expect(await factCount(kind.uid)).toBe(4);

    const result = await conceptService.deleteEntity(kind.uid, null);

    expect(await factCount(kind.uid)).toBe(0);
    expect(result.deletedFacts.map((f) => Number(f.fact_uid)).sort()).toEqual(
      [kind.factUid, ...individuals.map((i) => i.factUid)].sort(),
    );
  });
});
