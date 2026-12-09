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
 * #1305 (migration 022) did the same for disconnect (1487), removePart
 * (1190), takeOut (4692) and unrelateCause (1922), which took a fact UID and
 * deleted any fact, and added removeCauseBeginOf (4671) and removeCauseEndOf
 * (4672). Each now takes the other thing and deletes only its own relation's
 * fact between the two: a sub-relation, a sibling relation and the same
 * relation to a third thing all stay; disconnect works from either end; and
 * nothing to remove deletes nothing, without failing.
 *
 * #1315 (migration 023): removeAspect takes the aspect, not the 1727 fact's
 * UID, and deletes it only when `self > =1727 > aspect`. A number is one
 * entity per written value (#28), so aspects share them: the aspect's number goes only
 * when nothing else uses it, a use the caller can't see included. All seven
 * answer `removed`: the facts they deleted, empty when nothing matched.
 *
 * #1343 (migration 027): so do the first three and removeParticipant
 * (removeInvolvement with 5644, which now queries its own facts), so all
 * eleven answer `removed`.
 *
 * Content check (#1056): checks the methods as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("Remove methods delete their exact relation only — content check (#1271, #1305, #1315, #1343)", () => {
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
  const STATE = 790123;
  const CONNECTION = 1487;
  const LOGICAL_CONNECTION = 1445; // ⊂ 1487
  const PART_OF = 1190;
  const PART_OF_COLLECTION = 5623; // ⊂ 1190
  const FURNISHING = 5765; // ⊂ 4692
  const CAUSE = 1922;
  const CAUSE_OF_BEGIN = 4671; // ⊂ 1922
  const CAUSE_OF_END = 4672; // ⊂ 1922

  const REQUIRED_METHODS = [
    { kindUid: PHYSICAL_OBJECT, name: "removeFromLocation" },
    { kindUid: OCCURRENCE, name: "removeInvolvement" },
    { kindUid: SOCIAL_ENTITY, name: "removeOwnership" },
    { kindUid: OCCURRENCE, name: "removeParticipant" },
    { kindUid: PHYSICAL_OBJECT, name: "disconnect" },
    { kindUid: PHYSICAL_OBJECT, name: "removePart" },
    { kindUid: PHYSICAL_OBJECT, name: "takeOut" },
    { kindUid: STATE, name: "unrelateCause" },
    { kindUid: OCCURRENCE, name: "removeCauseBeginOf" },
    { kindUid: OCCURRENCE, name: "removeCauseEndOf" },
    { kindUid: PHYSICAL_OBJECT, name: "removeAspect" },
    { kindUid: PHYSICAL_OBJECT, name: "addQuantitativeAspect" },
  ];

  const suffix = `rx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  let gadget: number; // a physical object kind
  let doing: number; // an occurrence kind
  let mood: number; // a state kind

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

  /**
   * What a remove answers as `removed` (#1315), hydrated by the real resolver
   * (the harness's runtime answers passthrough): deleted facts come from the
   * rows the run deleted.
   */
  const answered = async (result: any): Promise<any[]> => {
    const resolved: any = await s.resolution.resolve(result.raw, [
      collectionUid,
    ]);
    return resolved.returnMap?.removed;
  };
  const removedOf = async (result: any): Promise<number[]> =>
    ((await answered(result)) ?? []).map((f: any) => Number(f._factUid));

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
          `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 LIMIT 1`,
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
    mood = (
      await mintKind(s.factService, {
        name: named("mood"),
        parentUid: STATE,
        collectionUid,
      })
    ).uid;
  }, 60000);

  /** A relation kind under `parentUid`, for a relation dev has no subtype of. */
  const subRelation = async (name: string, parentUid: number) =>
    (
      await mintKind(s.factService, {
        name: named(name),
        parentUid,
        collectionUid,
      })
    ).uid;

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

    const result = await invoke(thing, "removeFromLocation", {
      locationUid: place,
    });

    expect(await removedOf(result)).toEqual([located]);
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

    const result = await invoke(meeting, "removeInvolvement", {
      objectUid: thing,
      involvementRelUid: PARTICIPANT,
    });

    expect(await removedOf(result)).toEqual([participant]);
    expect(await remaining([participant, stakeholder])).toEqual([stakeholder]);
  }, 30000);

  it("removeParticipant leaves a stakeholder involvement (⊂ participant) of the same thing", async () => {
    const meeting = await individual("standup", doing);
    const thing = await individual("speaker", gadget);
    const [participant, stakeholder] = await relate(
      meeting,
      [PARTICIPANT, STAKEHOLDER],
      thing,
    );

    const result = await invoke(meeting, "removeParticipant", {
      participantUid: thing,
    });

    expect(await removedOf(result)).toEqual([participant]);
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

    const result = await invoke(owner, "removeOwnership", { ownedUid: owned });

    expect(await removedOf(result)).toEqual([ownership]);
    expect(await remaining([ownership, shared])).toEqual([shared]);
  }, 30000);

  it("#1343: with nothing to remove, the first three and removeParticipant answer [] and don't fail", async () => {
    const thing = await individual("lamp", gadget);
    const place = await individual("attic", gadget);
    const meeting = await individual("review", doing);
    const owner = await individual("collector", PERSON);
    const [contained] = await relate(thing, [CONTAINED_IN], place);
    const [stakeholder] = await relate(meeting, [STAKEHOLDER], thing);

    const calls: [number, string, Record<string, unknown>][] = [
      [thing, "removeFromLocation", { locationUid: place }],
      [
        meeting,
        "removeInvolvement",
        { objectUid: thing, involvementRelUid: PARTICIPANT },
      ],
      [meeting, "removeParticipant", { participantUid: thing }],
      [owner, "removeOwnership", { ownedUid: thing }],
    ];
    for (const [target, method, params] of calls) {
      const result = await invoke(target, method, params);
      expect([method, result.raw.deletedFacts ?? []]).toEqual([method, []]);
      expect([method, await answered(result)]).toEqual([method, []]);
    }
    expect(await remaining([contained, stakeholder])).toEqual([
      contained,
      stakeholder,
    ]);
  }, 30000);

  describe("#1305: the other thing, not a fact UID", () => {
    it("disconnect called on the connecting side leaves a sub-relation and another connection", async () => {
      const door = await individual("door", gadget);
      const room = await individual("room", gadget);
      const hall = await individual("hall", gadget);
      const [connection, logical] = await relate(
        door,
        [CONNECTION, LOGICAL_CONNECTION],
        room,
      );
      const [toHall] = await relate(door, [CONNECTION], hall);

      const result = await invoke(door, "disconnect", { targetUid: room });

      expect(await removedOf(result)).toEqual([connection]);
      expect(await remaining([connection, logical, toHall])).toEqual([
        logical,
        toHall,
      ]);
    }, 30000);

    it("disconnect called on the connected side removes the connection stored the other way round", async () => {
      const door = await individual("archway", gadget);
      const room = await individual("kitchen", gadget);
      const [connection] = await relate(door, [CONNECTION], room);

      const result = await invoke(room, "disconnect", { targetUid: door });

      expect(await removedOf(result)).toEqual([connection]);
      expect(await remaining([connection])).toEqual([]);
    }, 30000);

    it("removePart leaves a sub-relation and the part's place in another whole", async () => {
      const part = await individual("wheel", gadget);
      const whole = await individual("cart", gadget);
      const other = await individual("barrow", gadget);
      const [partOf, ofCollection] = await relate(
        part,
        [PART_OF, PART_OF_COLLECTION],
        whole,
      );
      const [inOther] = await relate(part, [PART_OF], other);

      const result = await invoke(part, "removePart", { wholeUid: whole });

      expect(await removedOf(result)).toEqual([partOf]);
      expect(await remaining([partOf, ofCollection, inOther])).toEqual([
        ofCollection,
        inOther,
      ]);
    }, 30000);

    it("takeOut leaves a sub-relation and another container", async () => {
      const keys = await individual("keys", gadget);
      const drawer = await individual("drawer", gadget);
      const box = await individual("box", gadget);
      const [contained, furnishing] = await relate(
        keys,
        [CONTAINED_IN, FURNISHING],
        drawer,
      );
      const [inBox] = await relate(keys, [CONTAINED_IN], box);

      const result = await invoke(keys, "takeOut", { containerUid: drawer });

      expect(await removedOf(result)).toEqual([contained]);
      expect(await remaining([contained, furnishing, inBox])).toEqual([
        furnishing,
        inBox,
      ]);
    }, 30000);

    it("unrelateCause leaves the cause of begin and another cause", async () => {
      const burst = await individual("burst pipe", doing);
      const leak = await individual("leak", doing);
      const flooded = await individual("flooded kitchen", mood);
      const [cause, ofBegin] = await relate(
        burst,
        [CAUSE, CAUSE_OF_BEGIN],
        flooded,
      );
      const [otherCause] = await relate(leak, [CAUSE], flooded);

      const result = await invoke(flooded, "unrelateCause", {
        causeUid: burst,
      });

      expect(await removedOf(result)).toEqual([cause]);
      expect(await remaining([cause, ofBegin, otherCause])).toEqual([
        ofBegin,
        otherCause,
      ]);
    }, 30000);

    it("removeCauseBeginOf leaves a sub-relation, the cause of end and another state", async () => {
      const finer = await subRelation("cause of sudden begin", CAUSE_OF_BEGIN);
      const storm = await individual("storm", doing);
      const wet = await individual("wet", mood);
      const cold = await individual("cold", mood);
      const [ofBegin, sudden, ofEnd] = await relate(
        storm,
        [CAUSE_OF_BEGIN, finer, CAUSE_OF_END],
        wet,
      );
      const [otherState] = await relate(storm, [CAUSE_OF_BEGIN], cold);

      const result = await invoke(storm, "removeCauseBeginOf", {
        stateUid: wet,
      });

      expect(await removedOf(result)).toEqual([ofBegin]);
      expect(await remaining([ofBegin, sudden, ofEnd, otherState])).toEqual([
        sudden,
        ofEnd,
        otherState,
      ]);
    }, 30000);

    it("removeCauseEndOf leaves a sub-relation and the cause of begin", async () => {
      const finer = await subRelation("cause of sudden end", CAUSE_OF_END);
      const thaw = await individual("thaw", doing);
      const frozen = await individual("frozen", mood);
      const [ofEnd, sudden, ofBegin] = await relate(
        thaw,
        [CAUSE_OF_END, finer, CAUSE_OF_BEGIN],
        frozen,
      );

      const result = await invoke(thaw, "removeCauseEndOf", {
        stateUid: frozen,
      });

      expect(await removedOf(result)).toEqual([ofEnd]);
      expect(await remaining([ofEnd, sudden, ofBegin])).toEqual([
        sudden,
        ofBegin,
      ]);
    }, 30000);

    it("with nothing to remove, a method deletes nothing and doesn't fail", async () => {
      const keys = await individual("spare keys", gadget);
      const drawer = await individual("desk drawer", gadget);
      const vase = await individual("vase", gadget);
      const [contained] = await relate(keys, [CONTAINED_IN], drawer);

      const result = await invoke(keys, "takeOut", { containerUid: vase });

      expect(result.raw.deletedFacts ?? []).toEqual([]);
      expect(await answered(result)).toEqual([]); // the caller can tell
      expect(await remaining([contained])).toEqual([contained]);
    }, 30000);

    it("none of them takes a fact UID any more", async () => {
      for (const { kindUid, name } of REQUIRED_METHODS.slice(4, -1)) {
        const method = await s.registry.lookup(kindUid, name);
        expect([name, method!.params.map((p) => p.name)]).toEqual([
          name,
          [
            {
              disconnect: "targetUid",
              removePart: "wholeUid",
              takeOut: "containerUid",
              unrelateCause: "causeUid",
              removeCauseBeginOf: "stateUid",
              removeCauseEndOf: "stateUid",
              removeAspect: "aspectUid",
            }[name],
          ],
        ]);
      }
    });
  });

  describe("#1315: removeAspect takes the aspect, and keeps a number something else uses", () => {
    const ASPECT = 790229;
    let heft: number; // an aspect kind
    let otherCollection: number;

    beforeAll(async () => {
      heft = (
        await mintKind(s.factService, {
          name: named("heft"),
          parentUid: ASPECT,
          collectionUid,
        })
      ).uid;
      otherCollection = Number(
        (
          await pgPool.query(
            `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 AND collection_uid <> $1 LIMIT 1`,
            [collectionUid],
          )
        ).rows[0].collection_uid,
      );
    }, 30000);

    /** owner gets a heft aspect valued `valueStr`; the aspect and its number. */
    const weigh = async (
      owner: number,
      valueStr: string,
      visible = [collectionUid],
      defaultCollection = collectionUid,
    ) => {
      const result: any = await s.runtime.invoke(
        owner,
        "addQuantitativeAspect",
        { aspectKindUid: heft, valueStr },
        visible,
        defaultCollection,
        defaultCollection,
      );
      const aspect = Number(result.raw.returnMap.aspect);
      // A number's UID is "#" and its text (#28, MDR-003): never Number()
      // it. That gives NaN, and NaN "is" NaN to toBe.
      const number = String(
        (
          await pgPool.query(
            `SELECT rh_object_uid FROM facts WHERE lh_object_uid = $1 AND rel_type_uid = 5025`,
            [aspect],
          )
        ).rows[0].rh_object_uid,
      );
      return { aspect, number };
    };

    const factsOf = async (uid: number | string) =>
      Number(
        (
          await pgPool.query(
            `SELECT count(*) FROM facts WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
            [uid],
          )
        ).rows[0].count,
      );

    const unique = () => `${Math.floor(Math.random() * 1e6)}.37`;

    it("removes the aspect, and its number only once the last aspect using it goes", async () => {
      const anvil = await individual("anvil", gadget);
      const crate = await individual("crate", gadget);
      const value = unique();
      const first = await weigh(anvil, value);
      const second = await weigh(crate, value);
      expect(first.number).toMatch(/^#/);
      expect(second.number).toBe(first.number); // the same text, the same number

      const result = await invoke(anvil, "removeAspect", {
        aspectUid: first.aspect,
      });

      expect(await answered(result)).toEqual([
        expect.objectContaining({
          lh: expect.objectContaining({ _uid: anvil }),
          rel: expect.objectContaining({ _uid: 1727 }),
          rh: expect.objectContaining({ _uid: first.aspect }),
        }),
      ]);
      expect(await factsOf(first.aspect)).toBe(0);
      expect(await factsOf(first.number)).toBeGreaterThan(0);

      await invoke(crate, "removeAspect", { aspectUid: second.aspect });

      expect(await factsOf(second.aspect)).toBe(0);
      expect(await factsOf(second.number)).toBe(0);
    }, 60000);

    it("keeps a number an aspect in a collection the caller can't see uses", async () => {
      const mine = await individual("my scale", gadget);
      const theirs = await individual("their scale", gadget);
      const value = unique();
      const own = await weigh(mine, value);
      // Someone who sees both collections weighs theirs in the other one,
      // reusing the number.
      const other = await weigh(
        theirs,
        value,
        [otherCollection, collectionUid],
        otherCollection,
      );
      expect(other.number).toBe(own.number);

      await invoke(mine, "removeAspect", { aspectUid: own.aspect });

      expect(await factsOf(own.aspect)).toBe(0);
      expect(await factsOf(own.number)).toBeGreaterThan(0);
    }, 60000);

    it("called on something that doesn't have the aspect, deletes nothing", async () => {
      const owner = await individual("barbell", gadget);
      const stranger = await individual("feather", gadget);
      const { aspect, number } = await weigh(owner, unique());
      const before = await factsOf(aspect);

      const result = await invoke(stranger, "removeAspect", {
        aspectUid: aspect,
      });

      expect(result.raw.deletedFacts ?? []).toEqual([]);
      expect(await answered(result)).toEqual([]);
      expect(await factsOf(aspect)).toBe(before);
      expect(await factsOf(number)).toBeGreaterThan(0);
    }, 60000);
  });
});
