import Redis from "ioredis";
import { Pool } from "pg";
import {
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import {
  ThingChange,
  ThingChangeBus,
} from "../../events/thing-change-bus.service";
import {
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
 * #1051: a fact update is decided on the fact's STORED collection, with the
 * delete rule, and a move needs the target too: only admins change or make
 * global facts. A refused update writes and announces nothing.
 *
 * Real services against the file's clone. The callers are described by hand,
 * so a "public" collection is simply one the user sees but doesn't own.
 */
describe("fact updates — caller scope, E2E (#1051)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let changes: ThingChange[] = [];
  let own: number;
  let shared: number;
  let kindUid: number;
  let userScope: DeleteScope;
  let adminScope: DeleteScope;

  const PHYSICAL_OBJECT = 730044;
  // 5754 "relation between physical objects": any two physical objects may
  // play its roles, so the fixtures pass Submit's check (#1266).
  const LINK_REL = 5754;

  /** A new fact between two new things, in `collection` (absent = global). */
  const fact = async (name: string, collection?: number) => {
    const a = await mintIndividual(s.factService, {
      name: `fx ${name} a`,
      kindUid,
      collectionUid: own,
    });
    const b = await mintIndividual(s.factService, {
      name: `fx ${name} b`,
      kindUid,
      collectionUid: own,
    });
    const [row] = await insertFacts(s.factService, [
      {
        lh_object_uid: a.uid,
        rel_type_uid: LINK_REL,
        rh_object_uid: b.uid,
        ...(collection === undefined ? {} : { collection_uid: collection }),
      },
    ]);
    return Number(row.fact_uid);
  };

  const stored = async (factUid: number) =>
    (
      await pgPool.query(
        `SELECT collection_uid, collection_name, partial_definition
           FROM facts WHERE fact_uid = $1`,
        [factUid],
      )
    ).rows[0];

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const thingChanges = new ThingChangeBus();
    thingChanges.onChange((change) => changes.push(change));
    s = await buildMethodServices(redis, { thingChanges });

    [own, shared] = (
      await pgPool.query(
        `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000
          ORDER BY collection_uid LIMIT 2`,
      )
    ).rows.map((r) => Number(r.collection_uid));
    userScope = {
      visibleCollections: [own, shared],
      writableCollections: [own],
      defaultCollectionId: own,
      isAdmin: false,
    };
    adminScope = { ...userScope, isAdmin: true };

    kindUid = await mintFixtureKind(s.factService, {
      name: "fx_updated",
      parentUid: PHYSICAL_OBJECT,
      collectionUid: own,
    });
  }, 60000);

  beforeEach(() => {
    changes = [];
  });

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("lets a user edit a fact in their own collection", async () => {
    const factUid = await fact("mine", own);
    changes = [];

    await s.factService.upsertFact(
      factUid,
      { partial_definition: "fx edited" },
      userScope,
    );

    expect((await stored(factUid)).partial_definition).toBe("fx edited");
    expect(changes.map((c) => c.kind)).toEqual(["fact-changed"]);
  }, 30000);

  it.each([
    ["a global fact", undefined],
    ["a fact in a collection they only read", "shared"],
  ])(
    "refuses a user %s, writing and announcing nothing",
    async (_label, where) => {
      const factUid = await fact(
        `refused ${where ?? "global"}`,
        where ? shared : undefined,
      );
      changes = [];

      await expect(
        s.factService.upsertFact(
          factUid,
          { partial_definition: "fx denied" },
          userScope,
        ),
      ).rejects.toThrow(UPDATE_DENIED_MESSAGE);

      expect((await stored(factUid)).partial_definition).not.toBe("fx denied");
      expect(changes).toEqual([]);
    },
    30000,
  );

  it("refuses a user moving their fact into global", async () => {
    const factUid = await fact("kept", own);

    await expect(
      s.factService.upsertFact(factUid, { collection_uid: 0 }, userScope),
    ).rejects.toThrow(UPDATE_DENIED_MESSAGE);

    expect(Number((await stored(factUid)).collection_uid)).toBe(own);
  }, 30000);

  it("lets an admin edit a global fact", async () => {
    const factUid = await fact("global");
    expect((await stored(factUid)).collection_uid).toBeNull();

    await s.factService.upsertFact(
      factUid,
      { partial_definition: "fx admin edit" },
      adminScope,
    );

    expect((await stored(factUid)).partial_definition).toBe("fx admin edit");
  }, 30000);

  it("lets an admin make a fact global: no collection, no collection name", async () => {
    const factUid = await fact("published", own);

    await s.factService.upsertFact(factUid, { collection_uid: 0 }, adminScope);

    expect(await stored(factUid)).toMatchObject({
      collection_uid: null,
      collection_name: "",
    });
  }, 30000);
});
