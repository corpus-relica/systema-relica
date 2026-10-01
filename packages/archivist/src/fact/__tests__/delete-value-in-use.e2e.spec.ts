import { Pool } from 'pg';
import Redis from 'ioredis';
import {
  DELETE_DENIED_MESSAGE,
  DeleteScope,
} from '@relica/websocket-contracts';
import { FactService } from '../fact.service';
import { GraphServicePg } from '../../graph/graph.service.pg';
import { ValueInUseError } from '../value-in-use';
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from '../../../test/e2e/harness';
import { buildMethodServices } from '../../../test/e2e/method-services';

/**
 * #1122: a value's link to the kind it qualifies (`teal > 1726 > colour`)
 * can't be deleted while another fact mentions the value: on either side, or
 * as a unit. Its links to other kinds don't count, uses deleted in the same
 * batch don't either, and a use the caller can't see gives the opaque
 * denial (#898).
 *
 * Real services against the file's clone. The caller owns collection
 * `own`; collection `hidden` is not visible to it.
 */
describe('deleting a value in use — E2E (#1122)', () => {
  const ASPECT_UID = 790229;
  const token = `inuse${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let own: number;
  let hidden: number;
  let scope: DeleteScope;
  let kind: number;
  let otherKind: number;
  let thing: number;

  const name = (label: string) => `${token} ${label}`;

  /** A new value of `kindUid`: its uid and its 1726 fact's uid. */
  const value = (label: string, kindUid = kind) =>
    mintKind(factService, {
      name: name(label),
      parentUid: kindUid,
      relTypeUid: 1726,
      relTypeName: 'is a qualification of',
      collectionUid: own,
    });

  /** `thing > rel > value`, in `collection`. */
  const useOf = async (
    valueUid: number,
    collection = own,
    columns: Record<string, unknown> = {},
  ) =>
    Number(
      (
        await insertFacts(factService, [
          {
            lh_object_uid: thing,
            lh_object_name: name('thing'),
            rel_type_uid: 5020,
            rel_type_name: 'is qualified as',
            rh_object_uid: valueUid,
            rh_object_name: '',
            collection_uid: collection,
            ...columns,
          },
        ])
      )[0].fact_uid,
    );

  const exists = async (factUid: number) =>
    (await pgPool.query('SELECT 1 FROM facts WHERE fact_uid = $1', [factUid]))
      .rowCount === 1;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    factService = services.factService;

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 2`,
    );
    [own, hidden] = collections.rows.map((row) => Number(row.collection_uid));
    scope = {
      visibleCollections: [own],
      writableCollections: [own],
      isAdmin: false,
    };

    kind = (
      await mintKind(factService, {
        name: name('shade'),
        parentUid: ASPECT_UID,
        collectionUid: own,
      })
    ).uid;
    otherKind = (
      await mintKind(factService, {
        name: name('tint'),
        parentUid: ASPECT_UID,
        collectionUid: own,
      })
    ).uid;
    thing = (
      await mintIndividual(factService, {
        name: name('thing'),
        kindUid: kind,
        collectionUid: own,
      })
    ).uid;
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it('deletes a value link nothing else mentions', async () => {
    const teal = await value('teal');

    await expect(
      factService.deleteFact(teal.factUid, scope),
    ).resolves.toMatchObject({ result: 'success' });
    expect(await exists(teal.factUid)).toBe(false);
  });

  it('refuses while a fact uses the value, naming that fact', async () => {
    const ochre = await value('ochre');
    const use = await useOf(ochre.uid);

    const refusal = factService.deleteFact(ochre.factUid, scope);
    await expect(refusal).rejects.toThrow(ValueInUseError);
    await expect(refusal).rejects.toThrow(`(fact ${use})`);
    expect(await exists(ochre.factUid)).toBe(true);
  });

  it('counts a fact using the value as its unit', async () => {
    const unit = await value('unit');
    await useOf(thing, own, {
      rel_type_uid: 5025,
      rel_type_name: 'has on scale as value',
      rh_object_uid: kind,
      uom_uid: unit.uid,
      uom_name: name('unit'),
    });

    await expect(factService.deleteFact(unit.factUid, scope)).rejects.toThrow(
      ValueInUseError,
    );
  });

  it('deletes the link and its use together in one batch', async () => {
    const sienna = await value('sienna');
    const use = await useOf(sienna.uid);

    await factService.deleteFacts([use, sienna.factUid], scope);

    expect(await exists(use)).toBe(false);
    expect(await exists(sienna.factUid)).toBe(false);
  });

  it('refuses a batch that leaves a use behind, deleting nothing', async () => {
    const umber = await value('umber');
    await useOf(umber.uid);
    const lonely = await value('lonely');

    await expect(
      factService.deleteFacts([lonely.factUid, umber.factUid], scope),
    ).rejects.toThrow(ValueInUseError);
    expect(await exists(lonely.factUid)).toBe(true);
    expect(await exists(umber.factUid)).toBe(true);
  });

  it('ignores the value’s links to other kinds', async () => {
    const amber = await value('amber');
    const [alsoTint] = await insertFacts(factService, [
      {
        lh_object_uid: amber.uid,
        lh_object_name: name('amber'),
        rel_type_uid: 1726,
        rel_type_name: 'is a qualification of',
        rh_object_uid: otherKind,
        rh_object_name: name('tint'),
        collection_uid: own,
      },
    ]);

    await factService.deleteFact(amber.factUid, scope);

    expect(await exists(amber.factUid)).toBe(false);
    expect(await exists(Number(alsoTint.fact_uid))).toBe(true);
  });

  it('denies opaquely when a use is in a collection the caller can’t see', async () => {
    const jade = await value('jade');
    await useOf(jade.uid, hidden);

    await expect(factService.deleteFact(jade.factUid, scope)).rejects.toThrow(
      DELETE_DENIED_MESSAGE,
    );
    expect(await exists(jade.factUid)).toBe(true);
  });
});
