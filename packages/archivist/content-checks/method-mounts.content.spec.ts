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
 * Where the reviewed methods are mounted — content check (#1302)
 *
 * A method's mount is the menu an agent sees for a kind, so a method is mounted
 * on the kind its relation's roles allow as `self` (#1271). Migration 020 moved:
 *   - the event methods (1388's ends and 1922's cause are occurrences) from
 *     state to occurrence: a plain state no longer offers them, an occurrence
 *     still does (occurrence is under state);
 *   - connect / getConnected (1487's connecting side) from physical object to
 *     connection assembly;
 *   - owns / getOwned / removeOwnership (called on the owner) from anything to
 *     social entity; getOwner stays on anything;
 * and removed the physical-object mounts of addInvolvement / removeInvolvement
 * (both are called on the occurrence).
 * Migration 024 (#1327) then moved isTriggeringOf / isTriggeredBy on to
 * creation or termination (1341), the only kind 2026 lets play its roles.
 *
 * The menus are read for fixture individuals the way an agent reads them
 * (`listMethods`), and one dry run per moved group shows Submit's check
 * accepting what the method writes on its new kind.
 *
 * Content check (#1056): checks the mounts as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist content:check`).
 * It installs nothing. A failure is a finding about dev content.
 */
describe("Where the reviewed methods are mounted — content check (#1302)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const ANYTHING = 730000;
  const PHYSICAL_OBJECT = 730044;
  const STATE = 790123;
  const OCCURRENCE = 193671;
  const CREATION_OR_TERMINATION = 1341;
  const CONNECTION_ASSEMBLY = 340022;
  const SOCIAL_ENTITY = 990157;
  const PERSON = 990010;

  const EVENT_METHODS = [
    "occursBefore",
    "occursAfter",
    "causeBeginOf",
    "causeEndOf",
    "getEffects",
  ];
  // #1327 (migration 024): 2026 grants triggering and triggered to creation
  // or termination 1341 only, so these moved on from occurrence.
  const TRIGGER_METHODS = ["isTriggeringOf", "isTriggeredBy"];
  const CONNECT_METHODS = ["connect", "getConnected"];
  const OWNER_METHODS = ["owns", "getOwned", "removeOwnership"];

  const MOUNTS: { name: string; on: number; notOn: number }[] = [
    ...EVENT_METHODS.map((name) => ({ name, on: OCCURRENCE, notOn: STATE })),
    ...TRIGGER_METHODS.map((name) => ({
      name,
      on: CREATION_OR_TERMINATION,
      notOn: OCCURRENCE,
    })),
    ...CONNECT_METHODS.map((name) => ({
      name,
      on: CONNECTION_ASSEMBLY,
      notOn: PHYSICAL_OBJECT,
    })),
    ...OWNER_METHODS.map((name) => ({
      name,
      on: SOCIAL_ENTITY,
      notOn: ANYTHING,
    })),
    { name: "addInvolvement", on: OCCURRENCE, notOn: PHYSICAL_OBJECT },
    { name: "removeInvolvement", on: OCCURRENCE, notOn: PHYSICAL_OBJECT },
  ];

  const suffix = `mnt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const named = (prefix: string) => `${prefix} ${suffix}`;

  const kind = async (name: string, parentUid: number) =>
    (
      await mintKind(s.factService, {
        name: named(name),
        parentUid,
        collectionUid,
      })
    ).uid;

  const individual = async (name: string, kindUid: number) =>
    (
      await mintIndividual(s.factService, {
        name: named(name),
        kindUid,
        collectionUid,
      })
    ).uid;

  const menu = async (uid: number): Promise<string[]> =>
    (await s.runtime.listMethods(uid, [collectionUid])).map((m) => m.name);

  const dryRun = (
    target: number,
    method: string,
    params: Record<string, unknown>,
  ) =>
    s.runtime.dryRunInvoke(
      target,
      method,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  // Fixture individuals, one per kind whose menu changed.
  let weather: number; // a plain state
  let storm: number; // an occurrence
  let thaw: number; // a second occurrence
  let opening: number; // a creation or termination
  let closing: number; // a second one
  let doorway: number; // a connection assembly
  let hall: number; // a plain physical object (a room)
  let chair: number; // a plain physical object
  let owner: number; // a person

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    for (const { name, on } of MOUNTS) {
      if (!(await s.registry.lookup(on, name))) {
        throw new Error(
          `Content check: method '${name}' is not mounted on ${on} in the dev snapshot`,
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

    weather = await individual("cold spell", await kind("weather", STATE));
    const event = await kind("happening", OCCURRENCE);
    storm = await individual("storm", event);
    thaw = await individual("thaw", event);
    const change = await kind("changeover", CREATION_OR_TERMINATION);
    opening = await individual("opening", change);
    closing = await individual("closing", change);
    doorway = await individual(
      "front door",
      await kind("doorway", CONNECTION_ASSEMBLY),
    );
    const furniture = await kind("furnishing", PHYSICAL_OBJECT);
    hall = await individual("hall", furniture);
    chair = await individual("chair", furniture);
    owner = await individual("owner", PERSON);
  }, 60000);

  it("each reviewed method is mounted on its new kind and not on its old one", async () => {
    for (const { name, on, notOn } of MOUNTS) {
      expect([name, on, !!(await s.registry.lookup(on, name))]).toEqual([
        name,
        on,
        true,
      ]);
      expect([name, notOn, !!(await s.registry.lookup(notOn, name))]).toEqual([
        name,
        notOn,
        false,
      ]);
    }
  }, 30000);

  it("a plain state is not offered the event methods, but keeps what is done to a state", async () => {
    const offered = await menu(weather);
    for (const name of EVENT_METHODS) expect(offered).not.toContain(name);
    expect(offered).toEqual(
      expect.arrayContaining([
        "causedByBegin",
        "getCauses",
        "setOccurrenceBegin",
      ]),
    );
  }, 30000);

  it("an occurrence is offered the event methods and the state methods", async () => {
    const offered = await menu(storm);
    expect(offered).toEqual(
      expect.arrayContaining([
        ...EVENT_METHODS,
        "addInvolvement",
        "causedByBegin",
        "setOccurrenceBegin",
      ]),
    );
  }, 30000);

  it("only a creation or termination is offered the trigger methods (#1327)", async () => {
    expect(await menu(opening)).toEqual(
      expect.arrayContaining([...TRIGGER_METHODS, ...EVENT_METHODS]),
    );
    const plain = await menu(storm);
    for (const name of TRIGGER_METHODS) expect(plain).not.toContain(name);
  }, 30000);

  it("only a connection assembly is offered connect; a room still finds its connections", async () => {
    expect(await menu(doorway)).toEqual(
      expect.arrayContaining([...CONNECT_METHODS, "getConnections"]),
    );
    const plain = await menu(chair);
    for (const name of CONNECT_METHODS) expect(plain).not.toContain(name);
    expect(plain).toContain("getConnections");
  }, 30000);

  it("only a social entity is offered the owner side; anything can be asked its owner", async () => {
    expect(await menu(owner)).toEqual(
      expect.arrayContaining([...OWNER_METHODS, "getOwner"]),
    );
    const plain = await menu(chair);
    for (const name of OWNER_METHODS) expect(plain).not.toContain(name);
    expect(plain).toContain("getOwner");
  }, 30000);

  it("a plain physical object is not offered the involvement methods", async () => {
    const plain = await menu(chair);
    expect(plain).not.toContain("addInvolvement");
    expect(plain).not.toContain("removeInvolvement");
  }, 30000);

  it("Submit's check accepts what the moved methods write on their new kinds", async () => {
    const runs: [string, Awaited<ReturnType<typeof dryRun>>][] = [
      [
        "occursBefore",
        await dryRun(storm, "occursBefore", { successorUid: thaw }),
      ],
      ["causeEndOf", await dryRun(storm, "causeEndOf", { stateUid: weather })],
      [
        "isTriggeringOf",
        await dryRun(opening, "isTriggeringOf", { targetUid: closing }),
      ],
      ["connect", await dryRun(doorway, "connect", { targetUid: hall })],
      ["owns", await dryRun(owner, "owns", { ownedUid: chair })],
    ];
    for (const [name, dry] of runs) {
      expect([name, dry.wouldCreate.length]).toEqual([name, 1]);
      expect([name, dry.validation?.valid]).toEqual([name, true]);
    }
  }, 60000);
});
