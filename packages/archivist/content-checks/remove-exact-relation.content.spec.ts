import { Pool } from "pg";
import Redis from "ioredis";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * Remove methods delete their exact relation only — content check (#1271)
 *
 * removeFromLocation (5138), removeInvolvement ($involvementRelUid) and
 * removeOwnership (4907) find the fact to delete with a `query:`, which
 * matches a relation's SUB-relations too unless the relation carries `=`.
 * Without it, removing "thing is located in place" also deleted "thing is
 * contained in place" (4692 ⊂ 5138) between the same two things. Migration
 * 017 put `=` on all three; each case writes the relation and one of its
 * sub-relations between the same two things, removes the relation, and
 * checks the sub-relation's fact stays.
 *
 * Content check (#1056): checks the methods as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("Remove methods delete their exact relation only — content check (#1271)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const SOCIAL_ENTITY = 990157; // removeOwnership's mount (#1302)
  const PERSON = 990010; // ⊂ social entity: the owner
  const PHYSICAL_OBJECT = 730044;
  const OCCURRENCE = 193671;
  const LOCATED_IN = 5138;
  const CONTAINED_IN = 4692; // containment of an individual physical object ⊂ 5138
  const PARTICIPANT = 5644;
  const STAKEHOLDER = 5602; // involvement as stakeholder ⊂ 5644
  const OWNERSHIP = 4907;

  const REQUIRED_METHODS = [
    { kindUid: PHYSICAL_OBJECT, name: "removeFromLocation" },
    { kindUid: OCCURRENCE, name: "removeInvolvement" },
    { kindUid: SOCIAL_ENTITY, name: "removeOwnership" },
  ];

  const suffix = `rx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  let gadget: number; // a physical object kind
  let doing: number; // an occurrence kind

  const individual = async (name: string, kindUid: number) =>
    (
      await mintIndividual(s.factService, {
        name: named(name),
        kindUid,
        collectionUid,
      })
    ).uid;

  /** Writes lh > rel > rh for each rel, returns the fact UIDs in order. */
  const relate = async (lh: number, rels: number[], rh: number) =>
    (
      await insertFacts(
        s.factService,
        rels.map((rel) => ({
          lh_object_uid: lh,
          rel_type_uid: rel,
          rh_object_uid: rh,
          collection_uid: collectionUid,
        })),
      )
    ).map((row) => Number(row.fact_uid));

  const invoke = (
    target: number,
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> =>
    s.runtime.invoke(
      target,
      method,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  const remaining = async (factUids: number[]): Promise<number[]> =>
    (
      await pgPool.query(
        `SELECT fact_uid FROM facts WHERE fact_uid = ANY($1::bigint[]) ORDER BY fact_uid`,
        [factUids],
      )
    ).rows.map((r) => Number(r.fact_uid));

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    for (const { kindUid, name } of REQUIRED_METHODS) {
      if (!(await s.registry.lookup(kindUid, name))) {
        throw new Error(
          `Content check: method '${name}' is not defined on ${kindUid} in the dev snapshot`,
        );
      }
    }

    collectionUid = Number(
      (
        await pgPool.query(
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid > 0 LIMIT 1`,
        )
      ).rows[0].collection_uid,
    );

    gadget = (
      await mintKind(s.factService, {
        name: named("gadget"),
        parentUid: PHYSICAL_OBJECT,
        collectionUid,
      })
    ).uid;
    doing = (
      await mintKind(s.factService, {
        name: named("tinkering"),
        parentUid: OCCURRENCE,
        collectionUid,
      })
    ).uid;
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("removeFromLocation leaves a containment (⊂ located in) between the same two things", async () => {
    const thing = await individual("thing", gadget);
    const place = await individual("shed", gadget);
    const [located, contained] = await relate(
      thing,
      [LOCATED_IN, CONTAINED_IN],
      place,
    );

    await invoke(thing, "removeFromLocation", { locationUid: place });

    expect(await remaining([located, contained])).toEqual([contained]);
  }, 30000);

  it("removeInvolvement leaves a stakeholder involvement (⊂ participant) of the same thing", async () => {
    const meeting = await individual("meeting", doing);
    const thing = await individual("attendee", gadget);
    const [participant, stakeholder] = await relate(
      meeting,
      [PARTICIPANT, STAKEHOLDER],
      thing,
    );

    await invoke(meeting, "removeInvolvement", {
      objectUid: thing,
      involvementRelUid: PARTICIPANT,
    });

    expect(await remaining([participant, stakeholder])).toEqual([stakeholder]);
  }, 30000);

  it("removeOwnership leaves a sub-relation of ownership between the same two things", async () => {
    // dev has no relation under 4907, so the check makes one.
    const coOwnership = (
      await mintKind(s.factService, {
        name: named("co-ownership"),
        parentUid: OWNERSHIP,
        collectionUid,
      })
    ).uid;
    const owner = await individual("owner", PERSON);
    const owned = await individual("owned", gadget);
    const [ownership, shared] = await relate(
      owner,
      [OWNERSHIP, coOwnership],
      owned,
    );

    await invoke(owner, "removeOwnership", { ownedUid: owned });

    expect(await remaining([ownership, shared])).toEqual([shared]);
  }, 30000);
});
