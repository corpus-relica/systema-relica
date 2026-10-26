import { Pool } from "pg";
import Redis from "ioredis";
import {
  e2ePool,
  e2eRedis,
  mintIndividual,
  mintKind,
} from "../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../test/e2e/method-services";

/**
 * Kind-taking methods check the kind's category — content check (#1268)
 *
 * A method that takes a kind used to trust it: `create` on "automobile
 * manufacturer" (a role) wrote "Volkswagen is classified as automobile
 * manufacturer". Since #1268 each of these methods asserts, before any write:
 *   - create                         since #1338 (migration 026): offered on
 *                                    physical-object kinds only, and asks for one
 *   - reclassify                     kindMayBeInstantiated (no role/relation);
 *                                    since #1338 it keeps the category first
 *   - addQualifiedAspect,
 *     addQuantitativeAspect          aspect
 *   - createOccurrence               occurrence
 *   - createState                    state, an occurrence kind refused (#1363:
 *                                    a state nothing is in, for Sightcone's goals)
 *   - enterState                     state (an occurrence kind is refused)
 *   - changeInto, endState           "via" kind: occurrence
 *   - assertFinding,
 *     instantiateElement             information (newVersion takes no kind
 *                                    since #1186: a version is of its own kind)
 *   - assertClaim                    act: occurrence; claim: information
 *   - defineRelationKind             supertype: relation
 * and recordWeather writes its wind direction as an angle (550029), since
 * wind direction (553777) is a role in the library.
 *
 * Each method gets one refused call (the message names the kind and its
 * category, and nothing is written) and one accepted call. Fixture kinds are
 * minted in the clone under the quintessential roots.
 *
 * Content check (#1056): checks these methods as stored on dev, on a
 * throwaway clone of the dev snapshot (`yarn workspace @relica/archivist
 * content:check`). It installs nothing, and fails if a method is missing. A
 * failure is a finding about dev content.
 */
describe("kind-taking methods check the kind's category — content check (#1268)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const ANYTHING = 730000;
  const PHYSICAL_OBJECT = 730044;
  const SOCIAL_ENTITY = 990157; // assertClaim's mount since #1271
  const PERSON = 990010;
  const ROLE = 160170;
  const RELATION = 2850;
  const OCCURRENCE = 193671;
  const STATE = 790123;
  const ASPECT = 790229;
  const INFORMATION = 970002;
  const CITY = 700008;
  const WIND_DIRECTION = 553777;
  const ANGLE = 550029;

  const REQUIRED_METHODS = [
    { kindUid: PHYSICAL_OBJECT, name: "create" },
    { kindUid: ANYTHING, name: "reclassify" },
    { kindUid: PHYSICAL_OBJECT, name: "addQualifiedAspect" },
    { kindUid: PHYSICAL_OBJECT, name: "addQuantitativeAspect" },
    { kindUid: OCCURRENCE, name: "createOccurrence" },
    { kindUid: STATE, name: "createState" },
    { kindUid: PHYSICAL_OBJECT, name: "enterState" },
    { kindUid: STATE, name: "changeInto" },
    { kindUid: STATE, name: "endState" },
    { kindUid: INFORMATION, name: "assertFinding" },
    { kindUid: INFORMATION, name: "instantiateElement" },
    { kindUid: SOCIAL_ENTITY, name: "assertClaim" },
    { kindUid: RELATION, name: "defineRelationKind" },
    { kindUid: CITY, name: "recordWeather" },
  ];

  const suffix = `kc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  // Fixture kinds, one per category, and individuals to call methods on.
  let roleKind: number;
  let relationKind: number;
  let poKind: number;
  let occurrenceKind: number;
  let stateKind: number;
  let aspectKind: number;
  let informationKind: number;
  let upperKind: number;
  let thing: number; // a poKind individual
  let document: number; // a value of informationKind (#1186)
  let someone: number; // a person (assertClaim is called on a social entity)
  let oakland: number;

  const kind = async (prefix: string, parentUid: number) =>
    (
      await mintKind(s.factService, {
        name: named(prefix),
        parentUid,
        collectionUid,
      })
    ).uid;

  const invoke = (
    target: number,
    method: string,
    params: Record<string, unknown>,
  ): Promise<any> =>
    s.runtime
      .invoke(
        target,
        method,
        params,
        [collectionUid],
        collectionUid,
        collectionUid,
      )
      .then((r: any) => r.raw ?? r);

  const factCount = async (): Promise<number> =>
    Number((await pgPool.query(`SELECT count(*) FROM facts`)).rows[0].count);

  /** The call is refused with `message` and writes nothing. */
  const refused = async (
    target: number,
    method: string,
    params: Record<string, unknown>,
    message: string | RegExp,
  ) => {
    const before = await factCount();
    await expect(invoke(target, method, params)).rejects.toThrow(message);
    expect(await factCount()).toBe(before);
  };

  const categoryOf = (uid: number) =>
    s.gellishBaseService._getCategoryInternal(uid);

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

    roleKind = await kind("maker role", ROLE);
    relationKind = await kind("linking relation", RELATION);
    poKind = await kind("gadget", PHYSICAL_OBJECT);
    occurrenceKind = await kind("tinkering", OCCURRENCE);
    stateKind = await kind("being warm", STATE);
    aspectKind = await kind("sheen", ASPECT);
    informationKind = await kind("memo", INFORMATION);
    upperKind = await kind("upper notion", ANYTHING);

    thing = (
      await mintIndividual(s.factService, {
        name: named("my gadget"),
        kindUid: poKind,
        collectionUid,
      })
    ).uid;
    someone = (
      await mintIndividual(s.factService, {
        name: named("my asserter"),
        kindUid: PERSON,
        collectionUid,
      })
    ).uid;
    // A piece of information is a value of its kind (#1121, #1186).
    document = (
      await mintKind(s.factService, {
        name: named("my memo"),
        parentUid: informationKind,
        relTypeUid: 1726,
        relTypeName: "is a qualification of",
        collectionUid,
      })
    ).uid;

    // Oakland, the city recordWeather is run on, looked up by name and kind.
    const city = await pgPool.query(
      `SELECT lh_object_uid FROM facts
        WHERE rel_type_uid = 1225 AND lh_object_name = 'Oakland' AND rh_object_uid = $1
        ORDER BY fact_uid LIMIT 1`,
      [CITY],
    );
    if (city.rows.length === 0) {
      throw new Error("Content check: no city 'Oakland' in the dev snapshot");
    }
    oakland = Number(city.rows[0].lh_object_uid);
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("the fixture kinds are in the categories the checks assume", async () => {
    expect(await categoryOf(roleKind)).toBe("role");
    expect(await categoryOf(relationKind)).toBe("relation");
    expect(await categoryOf(poKind)).toBe("physical object");
    expect(await categoryOf(occurrenceKind)).toBe("occurrence");
    expect(await categoryOf(stateKind)).toBe("state");
    expect(await categoryOf(aspectKind)).toBe("aspect");
    expect(await categoryOf(informationKind)).toBe("information");
    expect(await categoryOf(upperKind)).toBe("anything");
  });

  describe("create (#1338: physical objects only)", () => {
    const offered = async (kindUid: number) =>
      (await s.runtime.listMethods(kindUid, [collectionUid])).some(
        (m) => m.name === "create",
      );

    it("is offered on a physical-object kind, and on no other", async () => {
      expect(await offered(poKind)).toBe(true);
      for (const k of [
        roleKind,
        relationKind,
        occurrenceKind,
        stateKind,
        aspectKind,
        informationKind,
        upperKind,
      ]) {
        expect(await offered(k)).toBe(false);
      }
    });

    it("isn't sent to an aspect kind, so no aspect belongs to nothing", async () => {
      await refused(
        aspectKind,
        "create",
        { name: named("a sheen of nothing"), kindUid: aspectKind },
        /No method "create" found/,
      );
    });

    it("isn't sent to a role or relation kind", async () => {
      await refused(
        roleKind,
        "create",
        { name: named("Volkswagen"), kindUid: roleKind },
        /No method "create" found/,
      );
      await refused(
        relationKind,
        "create",
        { name: named("a link"), kindUid: relationKind },
        /No method "create" found/,
      );
    });

    it("makes an individual of a physical-object kind", async () => {
      const result = await invoke(poKind, "create", {
        name: named("another gadget"),
        kindUid: poKind,
      });
      expect(result.createdFacts).toHaveLength(1);
    });
  });

  describe("reclassify", () => {
    it("refuses a role as the new kind: an individual keeps its category (#1338)", async () => {
      await refused(
        thing,
        "reclassify",
        { fromKindUid: poKind, newKindUid: roleKind },
        /is a role: an individual keeps its category/,
      );
    });
  });

  describe("addQualifiedAspect / addQuantitativeAspect", () => {
    it("refuse a kind that is not an aspect", async () => {
      await refused(
        thing,
        "addQuantitativeAspect",
        { aspectKindUid: roleKind, valueStr: "3" },
        /is a role, not a kind of aspect/,
      );
      await refused(
        thing,
        "addQualifiedAspect",
        { aspectKindUid: informationKind, qualificationUid: informationKind },
        /is information, not a kind of aspect/,
      );
    });

    it("refuse wind direction, a role in the library", async () => {
      await refused(
        thing,
        "addQuantitativeAspect",
        { aspectKindUid: WIND_DIRECTION, valueStr: "270" },
        // named only if the check's collection can see it: the library's is elsewhere
        new RegExp(`${WIND_DIRECTION}\\)? is a role, not a kind of aspect`),
      );
    });

    it("write an aspect of an aspect kind", async () => {
      const result = await invoke(thing, "addQuantitativeAspect", {
        aspectKindUid: aspectKind,
        valueStr: "3",
      });
      expect(result.createdFacts.length).toBeGreaterThan(0);
    });
  });

  describe("createOccurrence", () => {
    it("refuses a physical-object kind", async () => {
      await refused(
        occurrenceKind,
        "createOccurrence",
        { name: named("a gadget"), kindUid: poKind },
        `"${named("gadget")}" (${poKind}) is a physical object, not a kind of occurrence`,
      );
    });

    it("makes an occurrence", async () => {
      const result = await invoke(occurrenceKind, "createOccurrence", {
        name: named("a session"),
        kindUid: occurrenceKind,
      });
      expect(result.createdFacts).toHaveLength(1);
    });
  });

  describe("createState (#1363: a state nothing is in)", () => {
    it("refuses an occurrence kind, called on a state kind or on the occurrence kind itself", async () => {
      await refused(
        stateKind,
        "createState",
        { name: named("a tinkering"), kindUid: occurrenceKind },
        /is an occurrence, not a kind of state/,
      );
      // Offered there too (an occurrence is a state), and refused.
      await refused(
        occurrenceKind,
        "createState",
        { name: named("another tinkering"), kindUid: occurrenceKind },
        /is an occurrence, not a kind of state/,
      );
    });

    it("refuses a physical-object kind", async () => {
      await refused(
        stateKind,
        "createState",
        { name: named("a gadget"), kindUid: poKind },
        `"${named("gadget")}" (${poKind}) is a physical object, not a kind of state`,
      );
    });

    it("makes a state of the kind, and nothing is in it", async () => {
      const result = await invoke(stateKind, "createState", {
        name: named("warmth wanted"),
        kindUid: stateKind,
      });
      expect(result.createdFacts).toHaveLength(1);
      const state = Number(result.returnMap.newEntity);
      const facts = await pgPool.query(
        `SELECT rel_type_uid, rh_object_uid FROM facts
          WHERE lh_object_uid = $1 OR rh_object_uid = $1`,
        [state],
      );
      expect(
        facts.rows.map((r) => [
          Number(r.rel_type_uid),
          Number(r.rh_object_uid),
        ]),
      ).toEqual([[1225, stateKind]]);
    });
  });

  describe("enterState / changeInto / endState", () => {
    it("enterState refuses an occurrence kind", async () => {
      await refused(
        thing,
        "enterState",
        { stateKindUid: occurrenceKind },
        /is an occurrence, not a kind of state/,
      );
    });

    it("changeInto and endState refuse a via kind that is not an occurrence", async () => {
      const entered = await invoke(thing, "enterState", {
        stateKindUid: stateKind,
      });
      const state = Number(entered.returnMap.state);

      await refused(
        state,
        "changeInto",
        { toStateKindUid: stateKind, viaOccurrenceKindUid: poKind },
        /is a physical object, not a kind of occurrence/,
      );
      await refused(
        state,
        "endState",
        { viaOccurrenceKindUid: stateKind },
        /is a state, not a kind of occurrence/,
      );

      const changed = await invoke(state, "changeInto", {
        toStateKindUid: stateKind,
        viaOccurrenceKindUid: occurrenceKind,
      });
      expect(changed.returnMap.toState).toBeDefined();
    });
  });

  describe("information methods", () => {
    it("assertFinding and instantiateElement refuse a kind that is not information", async () => {
      await refused(
        document,
        "assertFinding",
        { findingKindUid: occurrenceKind, findingName: named("f") },
        /is an occurrence, not a kind of information/,
      );
      await refused(
        document,
        "instantiateElement",
        { elementKindUid: poKind, elementName: named("e") },
        /is a physical object, not a kind of information/,
      );
    });

    it("assertFinding writes a finding of an information kind", async () => {
      const result = await invoke(document, "assertFinding", {
        findingKindUid: informationKind,
        findingName: named("finding"),
      });
      expect(result.returnMap.finding).toBeDefined();
    });

    it("assertClaim checks the act (occurrence) and the claim (information)", async () => {
      await refused(
        someone,
        "assertClaim",
        {
          actKindUid: stateKind,
          claimKindUid: informationKind,
          claimName: named("c"),
        },
        /is a state, not a kind of occurrence/,
      );
      await refused(
        someone,
        "assertClaim",
        {
          actKindUid: occurrenceKind,
          claimKindUid: roleKind,
          claimName: named("c"),
        },
        /is a role, not a kind of information/,
      );
    });
  });

  describe("defineRelationKind", () => {
    it("refuses a supertype that is not a relation", async () => {
      await refused(
        RELATION,
        "defineRelationKind",
        { name: named("is near"), supertypeUid: poKind },
        /is a physical object, not a kind of relation/,
      );
    });

    it("defines a relation kind under a relation", async () => {
      const result = await invoke(RELATION, "defineRelationKind", {
        name: named("is near"),
        supertypeUid: relationKind,
      });
      expect(result.returnMap.newKind).toBeDefined();
    });
  });

  describe("recordWeather", () => {
    it("writes the wind direction as an angle", async () => {
      const sky = await pgPool.query(
        `SELECT f.lh_object_uid FROM facts f
          WHERE f.rel_type_uid = 1726 AND f.rh_object_name = 'sky condition'
          ORDER BY f.fact_uid LIMIT 1`,
      );
      expect(sky.rows).toHaveLength(1);

      const result = await invoke(oakland, "recordWeather", {
        skyQualificationUid: Number(sky.rows[0].lh_object_uid),
        phenomenaUids: [],
        atMs: 1791400000000,
        temperatureF: 61,
        apparentTemperatureF: 60,
        relativeHumidityPct: 70,
        windSpeedMph: 9,
        windDirectionDeg: 250,
        surfacePressureHpa: 1015,
        precipitationMm: 0,
      });

      const kinds = (
        await pgPool.query(
          `SELECT rh_object_uid FROM facts
            WHERE fact_uid = ANY($1::bigint[]) AND rel_type_uid = 1225`,
          [result.createdFacts],
        )
      ).rows.map((r) => Number(r.rh_object_uid));
      expect(kinds).toContain(ANGLE);
      expect(kinds).not.toContain(WIND_DIRECTION);
    }, 30000);
  });
});
