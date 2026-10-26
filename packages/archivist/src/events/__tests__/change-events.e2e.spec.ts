import Redis from "ioredis";
import { Pool } from "pg";
import { EntityEvents, FactEvents } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../../websocket/archivist.gateway";
import { DeletionEventBus } from "../deletion-event-bus.service";
import { ThingChangeBus } from "../thing-change-bus.service";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintFixtureKind,
  mintIndividual,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * #1377: every committed rewrite of existing facts (an edit, a rename, a
 * collection update) reaches the sockets once, whoever makes it, with what a
 * copy of the facts needs to follow it; a dry run sends nothing.
 *
 * Real services against the file's clone, the gateway wired to their bus as
 * production wires it, on a server that records what it emits.
 */
describe("change events — E2E (#1377)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let emitted: Array<[string, any]>;
  let collectionUid: number;
  let kindUid: number;

  const PHYSICAL_OBJECT = 730044;
  // 5754 "relation between physical objects": any two physical objects may
  // play its roles, so the fixtures pass Submit's check (#1266).
  const LINK_REL = 5754;
  const RENAME = "fx_rename_announced";

  const individual = (name: string) =>
    mintIndividual(s.factService, { name, kindUid, collectionUid });

  const link = async (lh: number, rh: number) =>
    Number(
      (
        await insertFacts(s.factService, [
          {
            lh_object_uid: lh,
            rel_type_uid: LINK_REL,
            rh_object_uid: rh,
            collection_uid: collectionUid,
          },
        ])
      )[0].fact_uid,
    );

  const isNumber = (value: unknown) => typeof value === "number";

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const thingChanges = new ThingChangeBus();
    s = await buildMethodServices(redis, {
      deletionEvents: new DeletionEventBus(),
      thingChanges,
    });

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
    kindUid = await mintFixtureKind(s.factService, {
      name: "fx_announced",
      parentUid: PHYSICAL_OBJECT,
      collectionUid,
    });
    await defineFixtureMethod(s.author, {
      name: RENAME,
      kindUid,
      params: [{ name: "name", type: "string", required: true }],
      native: "renameEntity",
      returns: [{ key: "entity" }],
    });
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

  it("a rename announces every fact naming the thing, and which columns now hold the name", async () => {
    const dick = await individual("fx Dick");
    const jane = (await individual("fx Jane")).uid;
    const out = await link(dick.uid, jane);
    const back = await link(jane, dick.uid);
    // A synonym stores its phrase on the left: the rename leaves it (#894).
    const [synonym] = await insertFacts(s.factService, [
      {
        lh_object_uid: dick.uid,
        lh_object_name: "fx Dicky",
        rel_type_uid: 1981,
        rh_object_uid: dick.uid,
        collection_uid: collectionUid,
      },
    ]);
    emitted = [];

    const result = await s.entityRetrieval.renameEntity(
      dick.uid,
      "fx Richard",
      null,
    );

    expect(result.success).toBe(true);
    expect(emitted).toHaveLength(1);
    const [event, payload] = emitted[0];
    expect(event).toBe(EntityEvents.RENAMED);
    expect(payload.entity_uid).toBe(dick.uid);
    expect(payload.new_name).toBe("fx Richard");
    const bySet = Object.fromEntries(
      payload.changes.map((c: any) => [c.fact_uid, c.set]),
    );
    expect(bySet).toEqual({
      [dick.factUid]: { lh_object_name: "fx Richard" },
      [out]: { lh_object_name: "fx Richard" },
      [back]: { rh_object_name: "fx Richard" },
      [synonym.fact_uid]: { rh_object_name: "fx Richard" },
    });

    // Exactly the facts the database now holds under the new name.
    const named = (
      await pgPool.query(
        `SELECT fact_uid FROM facts
          WHERE (lh_object_uid = $1 AND lh_object_name = $2)
             OR (rh_object_uid = $1 AND rh_object_name = $2)`,
        [dick.uid, "fx Richard"],
      )
    ).rows.map((r) => Number(r.fact_uid));
    expect(Object.keys(bySet).map(Number).sort()).toEqual(named.sort());
  }, 30000);

  it("a fact edit announces the row as it now reads, its UIDs as numbers", async () => {
    const a = (await individual("fx Ann")).uid;
    const b = (await individual("fx Bob")).uid;
    const factUid = await link(a, b);
    emitted = [];

    await s.factService.upsertFact(
      factUid,
      { partial_definition: "fx edited" },
      null,
    );

    expect(emitted).toHaveLength(1);
    const [event, payload] = emitted[0];
    expect(event).toBe(FactEvents.UPDATED);
    expect(payload.fact).toMatchObject({
      fact_uid: factUid,
      lh_object_uid: a,
      rel_type_uid: LINK_REL,
      rh_object_uid: b,
      collection_uid: collectionUid,
      partial_definition: "fx edited",
    });
    for (const column of ["fact_uid", "collection_uid", "language_uid"]) {
      expect(isNumber(payload.fact[column])).toBe(true);
    }
  }, 30000);

  it("an edit that writes nothing announces nothing (#1051)", async () => {
    const a = (await individual("fx Cid")).uid;
    const b = (await individual("fx Dee")).uid;
    const factUid = await link(a, b);
    emitted = [];

    // A transport field and the stored collection again: no column changes.
    await s.factService.upsertFact(
      factUid,
      { userId: 36, collection_uid: collectionUid },
      null,
    );

    expect(emitted).toEqual([]);
  }, 30000);

  it("a collection update announces its classification and the new name", async () => {
    // A thing used as a collection, holding one fact (internal caller:
    // authorization is update-collection-scope's business, #1072).
    const collection = await individual("fx Notes");
    const a = (await individual("fx Eve")).uid;
    const [member] = await insertFacts(s.factService, [
      {
        lh_object_uid: a,
        rel_type_uid: LINK_REL,
        rh_object_uid: collection.uid,
        collection_uid: collection.uid,
      },
    ]);
    emitted = [];

    const result = await s.entityRetrieval.updateCollection(
      collection.uid,
      "fx Field notes",
      "fx about birds",
      null,
    );

    expect(result.success).toBe(true);
    expect(emitted).toHaveLength(1);
    const [event, payload] = emitted[0];
    expect(event).toBe(EntityEvents.COLLECTION_UPDATED);
    expect(payload).toMatchObject({
      collection_uid: collection.uid,
      collection_name: "fx Field notes",
      facts: [
        {
          fact_uid: collection.factUid,
          lh_object_uid: collection.uid,
          lh_object_name: "fx Field notes",
          partial_definition: "fx about birds",
          collection_uid: collectionUid,
        },
      ],
    });
    expect(
      (
        await pgPool.query(
          "SELECT collection_name FROM facts WHERE fact_uid = $1",
          [member.fact_uid],
        )
      ).rows[0].collection_name,
    ).toBe("fx Field notes");
  }, 30000);

  describe("the rename method (#1262)", () => {
    const invoke = (uid: number, name: string) =>
      s.runtime.invoke(
        uid,
        RENAME,
        { name },
        [collectionUid],
        collectionUid,
        collectionUid,
      );

    it("announces once, after its run commits", async () => {
      const fido = await individual("fx Fido");
      emitted = [];

      await invoke(fido.uid, "fx Rex");

      expect(emitted.map(([event]) => event)).toEqual([EntityEvents.RENAMED]);
      expect(emitted[0][1]).toMatchObject({
        entity_uid: fido.uid,
        new_name: "fx Rex",
        changes: [
          { fact_uid: fido.factUid, set: { lh_object_name: "fx Rex" } },
        ],
      });
    }, 30000);

    it("announces nothing for a dry run", async () => {
      const spot = await individual("fx Spot");
      emitted = [];

      await s.runtime.dryRunInvoke(
        spot.uid,
        RENAME,
        { name: "fx Patch" },
        [collectionUid],
        collectionUid,
        collectionUid,
      );

      expect(emitted).toEqual([]);
    }, 30000);

    it("announces nothing when the enclosing run fails later", async () => {
      const buddy = await individual("fx Buddy");
      emitted = [];

      await expect(
        s.graphService.runCommitted(async () => {
          await invoke(buddy.uid, "fx Max");
          throw new Error("a later step failed");
        }),
      ).rejects.toThrow("a later step failed");

      expect(emitted).toEqual([]);
    }, 30000);
  });
});
