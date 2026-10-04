import { Pool } from "pg";
import Redis from "ioredis";
import { LinearizationService } from "../linearization.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #1173: the core sample (`lineage:get-core-sample`) answers the facts of
 * one relation type on a kind and its supertypes, the kind's own last, in
 * the caller's collections. It always answered [] (its query got 2 of its 3
 * parameters, and the error was swallowed).
 *
 * Fixtures, all named with one unique token:
 *   A ⊂ physical object, B ⊂ A, R ⊂ role, R2 ⊂ role, b ⊂ B (individual)
 *   A > 4714 > R                                   (visible collection)
 *   B > 4714 > R2                                  (hidden collection)
 *   Q ⊂ physical object, C ⊂ A and C ⊂ Q, D ⊂ C, R3 ⊂ role (#1201)
 *   C > 4714 > R3                                  (visible collection)
 *   S ⊂ aspect                                       (#1251)
 *   S > 5738 "is by definition an intrinsic aspect of a" > A  (visible)
 *   D > 4714 > C: both ends in D's hierarchy         (visible)
 */
describe("core sample, in the caller collections — E2E (#1173)", () => {
  const PHYSICAL_OBJECT_UID = 730044;
  const ROLE_UID = 160170;
  const ANYTHING_UID = 730000;
  const CAN_PLAY_ROLE = 4714;
  const ASPECT_UID = 790229;
  const INTRINSIC_ASPECT = 5738;
  const token = `core${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let linearization: LinearizationService;
  let visible: number;
  let hidden: number;
  const uid: Record<string, number> = {};
  let grantOnA: number;
  let grantOnB: number;
  let grantOnC: number;
  let aspectFirst: number;
  let betweenDAndC: number;

  /** The fixture grants in a core sample, by fact UID, in its order. */
  const grants = (facts: any[]) =>
    facts
      .map((fact) => Number(fact.fact_uid))
      .filter((factUid) => [grantOnA, grantOnB, grantOnC].includes(factUid));

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    linearization = new LinearizationService(
      graphService,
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

    await kind("A", PHYSICAL_OBJECT_UID);
    await kind("B", uid.A);
    await kind("R", ROLE_UID);
    await kind("R2", ROLE_UID);
    await kind("Q", PHYSICAL_OBJECT_UID);
    await kind("C", uid.A);
    await insertFacts(factService, [
      {
        lh_object_uid: uid.C,
        lh_object_name: `${token} C`,
        rel_type_uid: 1146,
        rel_type_name: "is a specialization of",
        rh_object_uid: uid.Q,
        rh_object_name: `${token} Q`,
        collection_uid: visible,
      },
    ]);
    await kind("D", uid.C);
    await kind("R3", ROLE_UID);
    uid.b = (
      await mintIndividual(factService, {
        name: `${token} b`,
        kindUid: uid.B,
        collectionUid: visible,
      })
    ).uid;

    const grant = (player: string, role: string, collectionUid: number) => ({
      lh_object_uid: uid[player],
      lh_object_name: `${token} ${player}`,
      rel_type_uid: CAN_PLAY_ROLE,
      rel_type_name: "can have a role as a",
      rh_object_uid: uid[role],
      rh_object_name: `${token} ${role}`,
      collection_uid: collectionUid,
    });
    const [onA, onB, onC] = await insertFacts(factService, [
      grant("A", "R", visible),
      grant("B", "R2", hidden),
      grant("C", "R3", visible),
    ]);
    grantOnA = Number(onA.fact_uid);
    grantOnB = Number(onB.fact_uid);
    grantOnC = Number(onC.fact_uid);

    await kind("S", ASPECT_UID);
    const [backward, between] = await insertFacts(factService, [
      // stored the library's way: the aspect first, the 1986 phrase
      {
        lh_object_uid: uid.S,
        lh_object_name: `${token} S`,
        rel_type_uid: INTRINSIC_ASPECT,
        rel_type_name: "is by definition an intrinsic aspect of a",
        rh_object_uid: uid.A,
        rh_object_name: `${token} A`,
        collection_uid: visible,
      },
      grant("D", "C", visible),
    ]);
    aspectFirst = Number(backward.fact_uid);
    betweenDAndC = Number(between.fact_uid);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("returns a supertype's grant to its subtype", async () => {
    const facts = await linearization.getCoreSample(uid.B, CAN_PLAY_ROLE, [
      visible,
    ]);

    expect(grants(facts)).toEqual([grantOnA]);
    const fact = facts.find((f) => Number(f.fact_uid) === grantOnA);
    expect([Number(fact.lh_object_uid), Number(fact.rh_object_uid)]).toEqual([
      uid.A,
      uid.R,
    ]);
  });

  it("puts the kind's own facts after its supertypes'", async () => {
    const facts = await linearization.getCoreSample(uid.B, CAN_PLAY_ROLE, [
      visible,
      hidden,
    ]);

    expect(grants(facts)).toEqual([grantOnA, grantOnB]);
  });

  it("leaves out a fact in a collection the caller can't see", async () => {
    const facts = await linearization.getCoreSample(uid.A, CAN_PLAY_ROLE, [
      visible,
    ]);

    expect(grants(facts)).toEqual([grantOnA]);
  });

  it("sees nothing of a kind whose definition the caller can't see", async () => {
    const facts = await linearization.getCoreSample(uid.B, CAN_PLAY_ROLE, [
      hidden,
    ]);

    expect(grants(facts)).toEqual([]);
  });

  it("sees nothing with no collections", async () => {
    expect(await linearization.getCoreSample(uid.B, CAN_PLAY_ROLE, [])).toEqual(
      [],
    );
  });

  it("reads an individual's kind", async () => {
    const facts = await linearization.getCoreSample(uid.b, CAN_PLAY_ROLE, [
      visible,
    ]);

    expect(grants(facts)).toEqual([grantOnA]);
  });

  it("reads a kind with two parents once (#1201)", async () => {
    const facts = await linearization.getCoreSample(uid.D, CAN_PLAY_ROLE, [
      visible,
    ]);

    expect(grants(facts)).toEqual([grantOnA, grantOnC]);
  });

  it("reads the top of the hierarchy first, though it defines nothing (#1201)", async () => {
    const rootGrants = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE lh_object_uid = $1 AND rel_type_uid = $2`,
      [ANYTHING_UID, CAN_PLAY_ROLE],
    );
    const rootCollections = rootGrants.rows.map((row) =>
      Number(row.collection_uid),
    );
    expect(rootCollections.length).toBeGreaterThan(0);

    const facts = await linearization.getCoreSample(uid.B, CAN_PLAY_ROLE, [
      visible,
      hidden,
      ...rootCollections,
    ]);

    expect(Number(facts[0].lh_object_uid)).toBe(ANYTHING_UID);
    expect(grants(facts)).toEqual([grantOnA, grantOnB]);
  });

  it("returns a fact with the kind on the right; reading its roles is the caller's (#1251)", async () => {
    const facts = await linearization.getCoreSample(uid.B, INTRINSIC_ASPECT, [
      visible,
    ]);

    const fact = facts.find((f) => Number(f.fact_uid) === aspectFirst);
    expect(fact).toBeDefined();
    expect([Number(fact.lh_object_uid), Number(fact.rh_object_uid)]).toEqual([
      uid.S,
      uid.A,
    ]);
  });

  it("returns a fact between two kinds of the hierarchy once (#1251)", async () => {
    const facts = await linearization.getCoreSample(uid.D, CAN_PLAY_ROLE, [
      visible,
    ]);

    expect(
      facts.filter((f) => Number(f.fact_uid) === betweenDAndC),
    ).toHaveLength(1);
    expect(grants(facts)).toEqual([grantOnA, grantOnC]);
  });

  it("reports a query error instead of answering []", async () => {
    const broken = new LinearizationService(
      {
        execQuery: async () => {
          throw new Error("query failed");
        },
      } as any,
      (linearization as any).gellishBaseService,
    );

    await expect(
      broken.getCoreSample(uid.B, CAN_PLAY_ROLE, [visible]),
    ).rejects.toThrow("query failed");
  });
});
