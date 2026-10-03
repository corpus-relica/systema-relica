import Redis from 'ioredis';
import { Pool } from 'pg';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { GellishBaseService } from '../gellish-base.service';
import { e2ePool, e2eRedis, mintKind } from '../../../test/e2e/harness';
import { buildMethodServices } from '../../../test/e2e/method-services';

/**
 * #959: the specialization hierarchy draws each step of the cached lineage
 * with the relations the lineage is built from, 1146 and 1726, so a value's
 * step to its kind (a 1726 fact) is there, as is a kind's step through a
 * value it specializes.
 *
 * Fixtures: K ⊂ physical object, V a value of K (V > 1726 > K), W ⊂ V.
 */
describe('specialization hierarchy through values — E2E (#959)', () => {
  const PHYSICAL_OBJECT_UID = 730044;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let gellishBase: GellishBaseService;
  let visible: number;
  const uid: Record<string, number> = {};

  const steps = async (thing: number) =>
    (await gellishBase.getSpecializationHierarchy(thing, [visible])).facts.map(
      (fact: {
        lh_object_uid: unknown;
        rel_type_uid: unknown;
        rh_object_uid: unknown;
      }) => [
        Number(fact.lh_object_uid),
        Number(fact.rel_type_uid),
        Number(fact.rh_object_uid),
      ],
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    gellishBase = services.gellishBaseService;

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 1`,
    );
    visible = Number(collections.rows[0].collection_uid);

    const { factService } = services;
    uid.K = (
      await mintKind(factService, {
        name: 'hierarchy kind',
        parentUid: PHYSICAL_OBJECT_UID,
        collectionUid: visible,
      })
    ).uid;
    uid.V = (
      await mintKind(factService, {
        name: 'hierarchy value',
        parentUid: uid.K,
        relTypeUid: 1726,
        relTypeName: 'is a qualification of',
        collectionUid: visible,
      })
    ).uid;
    uid.W = (
      await mintKind(factService, {
        name: 'hierarchy kind under a value',
        parentUid: uid.V,
        collectionUid: visible,
      })
    ).uid;
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("draws a value's step to its kind, then the kind's own", async () => {
    const drawn = await steps(uid.V);
    expect(drawn.slice(0, 2)).toEqual([
      [uid.V, 1726, uid.K],
      [uid.K, 1146, PHYSICAL_OBJECT_UID],
    ]);
  });

  it('draws a kind’s step through a value it specializes', async () => {
    const drawn = await steps(uid.W);
    expect(drawn.slice(0, 3)).toEqual([
      [uid.W, 1146, uid.V],
      [uid.V, 1726, uid.K],
      [uid.K, 1146, PHYSICAL_OBJECT_UID],
    ]);
  });

  it('counts the kind among a value’s concepts', async () => {
    const { concepts } = await gellishBase.getSpecializationHierarchy(uid.V, [
      visible,
    ]);
    expect(concepts.map((c: { uid: unknown }) => Number(c.uid))).toEqual(
      expect.arrayContaining([uid.V, uid.K, PHYSICAL_OBJECT_UID]),
    );
  });
});
