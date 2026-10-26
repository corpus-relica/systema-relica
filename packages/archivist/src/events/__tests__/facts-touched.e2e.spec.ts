import Redis from "ioredis";
import { Pool } from "pg";
import { FactEvents } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../../websocket/archivist.gateway";
import { DeletionEventBus } from "../deletion-event-bus.service";
import { FactsTouchedService } from "../facts-touched.service";
import { ThingChangeBus } from "../thing-change-bus.service";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * #951: facts changed by direct SQL, then named with `facts:touched`. The
 * taxonomy caches follow, and the sockets hear the facts as they now read
 * and the ones that are gone, as Aperture needs them.
 *
 * Real services against the file's clone, the gateway wired to their bus as
 * production wires it, on a server that records what it emits. The direct
 * SQL is the point of the spec, hence the policy exceptions.
 */
describe("facts:touched — E2E (#951)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let touched: FactsTouchedService;
  let emitted: Array<[string, any]>;
  let collectionUid: number;

  const PHYSICAL_OBJECT = 730044;
  // 5754 "relation between physical objects": any two physical objects may
  // play its roles, so the fixtures pass Submit's check (#1266).
  const LINK_REL = 5754;

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const thingChanges = new ThingChangeBus();
    s = await buildMethodServices(redis, {
      deletionEvents: new DeletionEventBus(),
      thingChanges,
    });
    touched = new FactsTouchedService(
      s.graphService,
      s.cacheService,
      thingChanges,
    );

    const gateway = new ArchivistGateway(
      ...(Array(13).fill({}) as [
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
      ]),
      new DeletionEventBus(),
      thingChanges,
      {} as any,
      {} as any, // StatsHandlers (#1043)
      {} as any, // ReconcileHandlers (#1397)
      {} as any, // LibraryHandlers (#1340)
    );
    (gateway as any).onGatewayInit({
      emit: (event: string, payload: any) => emitted.push([event, payload]),
    });

    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
            ORDER BY collection_uid LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );
  }, 60000);

  beforeEach(() => {
    emitted = [];
  });

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("brings the caches and the sockets in line after a fact is moved and another deleted", async () => {
    const from = await mintFixtureKind(s.factService, {
      name: "fx_touched_from",
      parentUid: PHYSICAL_OBJECT,
      collectionUid,
    });
    const to = await mintFixtureKind(s.factService, {
      name: "fx_touched_to",
      parentUid: PHYSICAL_OBJECT,
      collectionUid,
    });
    const moved = await mintKind(s.factService, {
      name: "fx_touched_moved",
      parentUid: from,
      parentName: "fx_touched_from",
      collectionUid,
    });
    const a = await mintIndividual(s.factService, {
      name: "fx touched a",
      kindUid: to,
      collectionUid,
    });
    const b = await mintIndividual(s.factService, {
      name: "fx touched b",
      kindUid: to,
      collectionUid,
    });
    const [link] = await insertFacts(s.factService, [
      {
        lh_object_uid: a.uid,
        rel_type_uid: LINK_REL,
        rh_object_uid: b.uid,
        collection_uid: collectionUid,
      },
    ]);
    const linkUid = Number(link.fact_uid);

    // e2e-policy-exception: the direct SQL facts:touched recovers from
    await pgPool.query(
      `UPDATE facts SET rh_object_uid = $1, rh_object_name = 'fx_touched_to'
        WHERE fact_uid = $2`,
      [to, moved.factUid],
    );
    // e2e-policy-exception: the direct SQL facts:touched recovers from
    await pgPool.query(`DELETE FROM facts WHERE fact_uid = $1`, [linkUid]);
    expect((await s.cacheService.lineageOf(moved.uid)).map(Number)).toContain(
      from,
    );

    const summary = await touched.touch({
      factUids: [moved.factUid, linkUid],
    });

    expect(summary).toMatchObject({
      facts: 1,
      missing: [linkUid],
      entities: 0,
    });
    expect(summary.taxonomy?.failed).toEqual([]);
    const lineage = (await s.cacheService.lineageOf(moved.uid)).map(Number);
    expect(lineage).toContain(to);
    expect(lineage).not.toContain(from);

    expect(emitted).toHaveLength(1);
    const [event, payload] = emitted[0];
    expect(event).toBe(FactEvents.RESYNCED);
    expect(payload.missing).toEqual([linkUid]);
    expect(payload.facts).toHaveLength(1);
    expect(payload.facts[0]).toMatchObject({
      fact_uid: moved.factUid,
      lh_object_uid: moved.uid,
      rel_type_uid: 1146,
      rh_object_uid: to,
      rh_object_name: "fx_touched_to",
    });
  }, 60000);

  it("announces nothing for facts it can't find, past dropping them", async () => {
    const summary = await touched.touch({ factUids: [2_999_999_999] });

    expect(summary).toEqual({
      facts: 0,
      missing: [2_999_999_999],
      entities: 0,
      taxonomy: null,
    });
    expect(emitted).toEqual([
      [FactEvents.RESYNCED, { facts: [], missing: [2_999_999_999] }],
    ]);
  });
});
