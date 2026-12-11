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
  nonLibraryCollectionsSql,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";
import { Uid } from "@relica/types";

/**
 * #1173: the core sample (`lineage:get-core-sample`) answers the facts of
 * one relation type on a kind and its supertypes, the kind's own last, in
 * the caller's collections. It always answered [] (its query got 2 of its 3
 * parameters, and the error was swallowed).
 *
 * Fixtures, all named with one unique token:
 *   A ⊂ physical object, B ⊂ A, R ⊂ role, R2 ⊂ role, b ⊂ B (individual)
 *   A > 5343 > R                                   (visible collection)
 *   B > 5343 > R2                                  (hidden collection)
 *   Q ⊂ physical object, C ⊂ A and C ⊂ Q, D ⊂ C, R3 ⊂ role (#1201)
 *   C > 5343 > R3                                  (visible collection)
 *   S ⊂ aspect                                       (#1251)
 *   S > 5738 "is by definition an intrinsic aspect of a" > A  (visible)
 *   D > 5343 > C: both ends in D's hierarchy         (visible)
 *
 * The grants are 5343 "can by definition possibly play a role as a", Gellish
 * 2020's (#16, #22): 2012's 4714 has no facts on 2020. Relica writes them
 * player first; the library's are role first.
 */
describe("core sample, in the caller collections — E2E (#1173)", () => {
  const PHYSICAL_OBJECT_UID = "730044";
  const ROLE_UID = "160170";
  const ANYTHING_UID = "730000";
  const CAN_PLAY_ROLE = "5343";
  const ASPECT_UID = "790229";
  const INTRINSIC_ASPECT = "5738";
  const token = `core${Date.now()}${Math.random().toString(36).slice(2, 6)}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let linearization: LinearizationService;
  let visible: Uid;
  let hidden: Uid;
  const uid: Record<string, Uid> = {};
  let grantOnA: Uid;
  let grantOnB: Uid;
  let grantOnC: Uid;
  let aspectFirst: Uid;
  let betweenDAndC: Uid;

  /** The fixture grants in a core sample, by fact UID, in its order. */
  const grants = (facts: any[]) =>
    facts
      .map((fact) => fact.fact_uid as Uid)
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

    const collections = await pgPool.query(nonLibraryCollectionsSql(2));
    [visible, hidden] = collections.rows.map((row) => row.collection_uid);

    const { factService } = services;
    const kind = async (name: string, parentUid: Uid) =>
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
        rel_type_uid: "1146",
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

    const grant = (player: string, role: string, collectionUid: Uid) => ({
      lh_object_uid: uid[player],
      lh_object_name: `${token} ${player}`,
      rel_type_uid: CAN_PLAY_ROLE,
      rel_type_name: "can by definition possibly play a role as a",
      rh_object_uid: uid[role],
      rh_object_name: `${token} ${role}`,
      collection_uid: collectionUid,
    });
    const [onA, onB, onC] = await insertFacts(factService, [
      grant("A", "R", visible),
      grant("B", "R2", hidden),
      grant("C", "R3", visible),
    ]);
    grantOnA = onA.fact_uid;
    grantOnB = onB.fact_uid;
    grantOnC = onC.fact_uid;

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
    aspectFirst = backward.fact_uid;
    betweenDAndC = between.fact_uid;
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
    const fact = facts.find((f) => f.fact_uid === grantOnA);
    expect([fact.lh_object_uid, fact.rh_object_uid]).toEqual([uid.A, uid.R]);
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
    // The library grants roles to "anything" role first
    // (`relator > 5343 > anything`), so the root is on either end.
    const rootGrants = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE $1 IN (lh_object_uid, rh_object_uid) AND rel_type_uid = $2`,
      [ANYTHING_UID, CAN_PLAY_ROLE],
    );
    const rootCollections = rootGrants.rows.map((row) => row.collection_uid);
    expect(rootCollections.length).toBeGreaterThan(0);
    // The hierarchy is read in the caller's collections, so the caller also
    // sees physical object's own chain up to the root (#22: on Gellish 2020
    // it lies in other collections than the root's grants).
    const chain = await pgPool.query(
      `WITH RECURSIVE up(uid) AS (
         SELECT $1::text COLLATE "C"
         UNION SELECT f.rh_object_uid FROM facts f JOIN up ON f.lh_object_uid = up.uid
          WHERE f.rel_type_uid = '1146')
       SELECT DISTINCT f.collection_uid FROM facts f JOIN up ON f.lh_object_uid = up.uid
        WHERE f.rel_type_uid = '1146' AND f.collection_uid IS NOT NULL`,
      [PHYSICAL_OBJECT_UID],
    );
    const chainCollections = chain.rows.map((row) => row.collection_uid);

    const facts = await linearization.getCoreSample(uid.B, CAN_PLAY_ROLE, [
      visible,
      hidden,
      ...rootCollections,
      ...chainCollections,
    ]);

    expect([facts[0].lh_object_uid, facts[0].rh_object_uid]).toContain(
      ANYTHING_UID,
    );
    expect(grants(facts)).toEqual([grantOnA, grantOnB]);
  });

  it("returns a fact with the kind on the right; reading its roles is the caller's (#1251)", async () => {
    const facts = await linearization.getCoreSample(uid.B, INTRINSIC_ASPECT, [
      visible,
    ]);

    const fact = facts.find((f) => f.fact_uid === aspectFirst);
    expect(fact).toBeDefined();
    expect([fact.lh_object_uid, fact.rh_object_uid]).toEqual([uid.S, uid.A]);
  });

  it("returns a fact between two kinds of the hierarchy once (#1251)", async () => {
    const facts = await linearization.getCoreSample(uid.D, CAN_PLAY_ROLE, [
      visible,
    ]);

    expect(facts.filter((f) => f.fact_uid === betweenDAndC)).toHaveLength(1);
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
