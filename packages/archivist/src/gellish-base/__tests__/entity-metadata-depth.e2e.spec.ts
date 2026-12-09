import Redis from "ioredis";
import { Pool } from "pg";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { GellishBaseService } from "../gellish-base.service";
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
 * #1401: batch entity metadata answers how deep a thing stands below its
 * category root, along the longest route through the caller's 1146/1726
 * facts, on the seeded library.
 *
 * Fixtures under physical object: A ⊂ PO, B ⊂ A, D ⊂ B and D ⊂ PO (a
 * diamond), V a value of B, I an individual of A and of D; N ⊂ M ⊂ PO with
 * M's fact in a collection the caller may not see.
 */
describe("entity metadata depth — E2E (#1401)", () => {
  const PHYSICAL_OBJECT_UID = "730044";
  const ANYTHING_UID = "730000";

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let gellishBase: GellishBaseService;
  let visible: Uid;
  let hidden: Uid;
  const uid: Record<string, Uid> = {};

  const depths = async (uids: Uid[], scope: Uid[]) =>
    (
      await gellishBase.getEntitiesMetadata(uids, scope, { depth: true })
    ).entities.map((e) => [e.uid, e.category, e.depth]);

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    gellishBase = services.gellishBaseService;

    // The collection holding physical object's own definition, so the roots
    // are visible too, and another one the caller won't see.
    const library = await pgPool.query(
      `SELECT collection_uid FROM facts
       WHERE lh_object_uid = $1 AND rel_type_uid = '1146'
         AND collection_uid IS NOT NULL LIMIT 1`,
      [PHYSICAL_OBJECT_UID],
    );
    visible = library.rows[0].collection_uid;
    const other = await pgPool.query(nonLibraryCollectionsSql(1, "$1"), [
      visible,
    ]);
    hidden = other.rows[0].collection_uid;

    const { factService } = services;
    const kind = async (
      name: string,
      parentUid: Uid,
      collectionUid = visible,
    ) => (await mintKind(factService, { name, parentUid, collectionUid })).uid;
    uid.A = await kind("depth A", PHYSICAL_OBJECT_UID);
    uid.B = await kind("depth B", uid.A);
    uid.D = await kind("depth D", uid.B);
    await insertFacts(factService, [
      {
        lh_object_uid: uid.D,
        lh_object_name: "depth D",
        rel_type_uid: "1146",
        rel_type_name: "is a specialization of",
        rh_object_uid: PHYSICAL_OBJECT_UID,
        collection_uid: visible,
      },
    ]);
    uid.V = (
      await mintKind(factService, {
        name: "depth value",
        parentUid: uid.B,
        relTypeUid: "1726",
        relTypeName: "is a qualification of",
        collectionUid: visible,
      })
    ).uid;
    uid.I = (
      await mintIndividual(factService, {
        name: "depth individual",
        kindUid: uid.A,
        collectionUid: visible,
      })
    ).uid;
    await insertFacts(factService, [
      {
        lh_object_uid: uid.I,
        lh_object_name: "depth individual",
        rel_type_uid: "1225",
        rel_type_name: "is classified as a",
        rh_object_uid: uid.D,
        collection_uid: visible,
      },
    ]);
    uid.M = await kind("depth hidden middle", PHYSICAL_OBJECT_UID, hidden);
    uid.N = await kind("depth below hidden", uid.M);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("puts the category root at 0 and counts steps below it", async () => {
    expect(
      await depths(
        [PHYSICAL_OBJECT_UID, ANYTHING_UID, uid.A, uid.B],
        [visible],
      ),
    ).toEqual([
      [PHYSICAL_OBJECT_UID, "physical-object", 0],
      [ANYTHING_UID, "anything", 0],
      [uid.A, "physical-object", 1],
      [uid.B, "physical-object", 2],
    ]);
  });

  it("takes the longest route through two supertypes", async () => {
    expect(await depths([uid.D], [visible])).toEqual([
      [uid.D, "physical-object", 3],
    ]);
  });

  it("puts a value one below its kind and an individual at its deepest kind", async () => {
    expect(await depths([uid.V, uid.I], [visible])).toEqual([
      [uid.V, "physical-object", 3],
      [uid.I, "physical-object", 3],
    ]);
  });

  it("gives no depth when the route passes a fact the caller can't see", async () => {
    expect(await depths([uid.N], [visible])).toEqual([
      [uid.N, "anything", undefined],
    ]);
    expect(await depths([uid.N], [visible, hidden])).toEqual([
      [uid.N, "physical-object", 2],
    ]);
  });

  it("answers no depth unless asked", async () => {
    const { entities } = await gellishBase.getEntitiesMetadata(
      [uid.D],
      [visible],
    );
    expect(entities[0]).not.toHaveProperty("depth");
  });
});
