import { Pool } from 'pg';
import Redis from 'ioredis';
import { SearchService } from '../search.service';
import { GraphServicePg } from '../../graph/graph.service.pg';
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from '../../../test/e2e/harness';
import { buildMethodServices } from '../../../test/e2e/method-services';

/**
 * #1104: a picker restricted to a kind lists either the kind and its
 * subtypes (`constraint`), or the individuals classified under the kind or
 * any of its subtypes (`individuals-of`), in the caller's collections.
 *
 * Fixtures, all named with one unique token:
 *   A ⊂ physical object, B ⊂ A (leaf), Z ⊂ physical object (unrelated)
 *   x ⊂ A, y ⊂ B, z ⊂ Z, d ⊂ A and ⊂ B            (visible collection)
 *   w ⊂ B                                          (hidden collection)
 */
describe('search pickers restricted to a kind — E2E (#1104)', () => {
  const PHYSICAL_OBJECT_UID = 730044;
  const token = `pick${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let search: SearchService;
  let visible: number;
  let hidden: number;
  const uid: Record<string, number> = {};

  const individualsOf = (
    kindUid: number,
    term = token,
    scope = [visible],
    page = 1,
    pageSize = 50,
  ) =>
    search.searchGeneral(
      term,
      0,
      page,
      pageSize,
      { type: 'individuals-of', uid: kindUid },
      false,
      scope,
    );

  const kindsOf = (
    kindUid: number,
    exclude?: number[],
    withoutValues?: boolean,
  ) =>
    search.searchGeneral(
      token,
      0,
      1,
      50,
      { type: 'constraint', uid: kindUid, exclude, withoutValues },
      false,
      [visible],
    );

  const lhUids = (result: { facts: any[] }) =>
    result.facts.map((fact) => Number(fact.lh_object_uid)).sort();

  const sorted = (...names: string[]) => names.map((n) => uid[n]).sort();

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    search = new SearchService(
      graphService,
      services.cacheService,
      services.gellishBaseService,
    );

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 2`,
    );
    [visible, hidden] = collections.rows.map((row) =>
      Number(row.collection_uid),
    );

    const { factService } = services;
    const kind = async (name: string, parentUid: number) =>
      (uid[name] = (
        await mintKind(factService, {
          name: `${token} ${name}`,
          parentUid,
          collectionUid: visible,
        })
      ).uid);
    const individual = async (
      name: string,
      kindUid: number,
      collectionUid = visible,
    ) =>
      (uid[name] = (
        await mintIndividual(factService, {
          name: `${token} ${name}`,
          kindUid,
          collectionUid,
        })
      ).uid);

    await kind('A', PHYSICAL_OBJECT_UID);
    await kind('B', uid.A);
    await kind('Z', PHYSICAL_OBJECT_UID);
    await kind('Q', PHYSICAL_OBJECT_UID);
    // A value of Q (`v > 1726 > Q`), in Q's cone like a subtype.
    uid.v = (
      await mintKind(factService, {
        name: `${token} v`,
        parentUid: uid.Q,
        relTypeUid: 1726,
        relTypeName: 'is a qualification of',
        collectionUid: visible,
      })
    ).uid;
    await individual('x', uid.A);
    await individual('y', uid.B);
    await individual('z', uid.Z);
    await individual('d', uid.A);
    await insertFacts(factService, [
      {
        lh_object_uid: uid.d,
        lh_object_name: `${token} d`,
        rel_type_uid: 1225,
        rel_type_name: 'is classified as a',
        rh_object_uid: uid.B,
        rh_object_name: `${token} B`,
        collection_uid: visible,
      },
    ]);
    await individual('w', uid.B, hidden);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe('individuals-of', () => {
    it('lists the individuals of the kind and its subtypes, each once', async () => {
      const result = await individualsOf(uid.A);

      expect(lhUids(result)).toEqual(sorted('x', 'y', 'd'));
      expect(result.totalCount).toBe(3);
      expect(result.facts.every((fact) => fact.rel_type_uid === 1225)).toBe(
        true,
      );
    });

    it('lists only the leaf kind own individuals', async () => {
      const result = await individualsOf(uid.B);

      expect(lhUids(result)).toEqual(sorted('y', 'd'));
    });

    it('lists them all with an empty term', async () => {
      const result = await individualsOf(uid.A, '');

      expect(lhUids(result)).toEqual(sorted('x', 'y', 'd'));
    });

    it('lists every visible individual for 730000 "anything"', async () => {
      const result = await individualsOf(730000);

      expect(lhUids(result)).toEqual(sorted('x', 'y', 'z', 'd'));
    });

    it('pages through distinct individuals', async () => {
      const first = await individualsOf(uid.A, token, [visible], 1, 2);
      const second = await individualsOf(uid.A, token, [visible], 2, 2);

      expect(first.facts).toHaveLength(2);
      expect(second.facts).toHaveLength(1);
      expect(first.totalCount).toBe(3);
      expect([...lhUids(first), ...lhUids(second)].sort()).toEqual(
        sorted('x', 'y', 'd'),
      );
    });

    it('shows an individual in another visible collection', async () => {
      const result = await individualsOf(uid.B, token, [visible, hidden]);

      expect(lhUids(result)).toEqual(sorted('y', 'd', 'w'));
    });

    it('lists nothing with an empty scope', async () => {
      expect(await individualsOf(uid.A, token, [])).toEqual({
        facts: [],
        totalCount: 0,
      });
    });
  });

  describe('constraint (kinds)', () => {
    it('lists the kind itself and its subtypes, not their individuals', async () => {
      const result = await kindsOf(uid.A);

      expect([...new Set(lhUids(result))]).toEqual(sorted('A', 'B'));
    });

    it('restricts a kind without subtypes to itself', async () => {
      const result = await kindsOf(uid.B);

      expect([...new Set(lhUids(result))]).toEqual([uid.B]);
    });

    it('leaves out an excluded kind and its subtypes (#1122)', async () => {
      const result = await kindsOf(PHYSICAL_OBJECT_UID, [uid.A]);
      const listed = new Set(lhUids(result));

      expect(listed.has(uid.Z)).toBe(true);
      expect(listed.has(uid.A)).toBe(false);
      expect(listed.has(uid.B)).toBe(false);
    });

    it("lists a kind's values without the request", async () => {
      const result = await kindsOf(uid.Q);

      expect([...new Set(lhUids(result))]).toEqual(sorted('Q', 'v'));
    });

    it('leaves out the values on request (#1123)', async () => {
      const result = await kindsOf(uid.Q, undefined, true);

      expect([...new Set(lhUids(result))]).toEqual([uid.Q]);
    });
  });
});
