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
 * Methods of a kind, methods of its individuals — content check (#1304)
 *
 * A method is wired to a kind by 1727 (the kind itself has it) or 2069 (the
 * kind's individuals have it), and since #1304 the runtime keeps them apart:
 * a kind is offered and sent only the first, an individual only the second.
 * Migration 021 wired each method on the side its callers use:
 *   - create, createKind, createOccurrence, openPeriod, findOrCreatePoint,
 *     getSupertypes, getSubtypes are the kind's (1727); since #1338 create
 *     is wired on physical object only (migration 026), and since #1363
 *     createState on state (migration 032);
 *   - rename, addAlias, getEntity, relateTo, getDescriptions and the
 *     depiction methods are wired both ways.
 *
 * The sweep reads every live body's nested `invoke:` steps and checks each
 * callee is wired for the side its target is on: a literal kind UID or a
 * `…Kind…` param is a kind; the method's own target is the caller's side;
 * anything the body made or queried is an individual.
 *
 * Content check (#1056): checks the wirings as stored on dev, on a throwaway
 * clone of the dev snapshot (`yarn workspace @relica/archivist content:check`).
 * It installs nothing. A failure is a finding about dev content.
 */
describe("Methods of a kind, methods of its individuals — content check (#1304)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;

  const PHYSICAL_OBJECT = 730044;
  const STATE = 790123;
  const OCCURRENCE = 193671;
  const CAR = 670024; // library kind, under vehicle 670122 (getDriver's mount)

  const KIND_SIDE = [
    "create",
    "createKind",
    "createOccurrence",
    "createState",
    "openPeriod",
    "findOrCreatePoint",
    "getSupertypes",
    "getSubtypes",
  ];
  const BOTH_SIDES = [
    "rename",
    "addAlias",
    "getEntity",
    "relateTo",
    "getDescriptions",
    "addDepiction",
    "getDepictions",
    "linkDepiction",
  ];

  type Side = "kind" | "individual";
  let sidesOf: Map<string, Set<Side>>;
  let bodyOf: Map<string, string>;

  const suffix = `sid_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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

  const menu = async (uid: number, forIndividuals = false) =>
    (await s.runtime.listMethods(uid, [collectionUid], { forIndividuals })).map(
      (m) => m.name,
    );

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

  let gadget: number; // a kind of physical object
  let widget: number; // one of its individuals
  let zephyrsCar: number; // a car
  let storm: number; // an occurrence
  let mood: number; // a kind of state

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);

    sidesOf = new Map();
    bodyOf = new Map();
    for (const row of await s.registry.listAll()) {
      bodyOf.set(row.name, row.dsl);
      const sides = sidesOf.get(row.name) ?? new Set<Side>();
      sides.add(row.wiringType === "static" ? "kind" : "individual");
      sidesOf.set(row.name, sides);
    }
    for (const name of [
      ...KIND_SIDE,
      ...BOTH_SIDES,
      "getDriver",
      "addSynonym",
    ]) {
      if (!sidesOf.has(name)) {
        throw new Error(
          `Content check: method '${name}' is not in the dev snapshot`,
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

    gadget = await kind("gadget", PHYSICAL_OBJECT);
    widget = await individual("widget", gadget);
    zephyrsCar = await individual("Zephyr's car", CAR);
    storm = await individual("storm", await kind("squall", OCCURRENCE));
    mood = await kind("mood", STATE);
  }, 60000);

  it("each method is wired for the side its callers use", () => {
    for (const name of KIND_SIDE)
      expect([name, [...sidesOf.get(name)!]]).toEqual([name, ["kind"]]);
    for (const name of BOTH_SIDES)
      expect([name, [...sidesOf.get(name)!].sort()]).toEqual([
        name,
        ["individual", "kind"],
      ]);
  });

  it("every nested invoke in a live body reaches a method wired for its target's side", async () => {
    const problems: string[] = [];
    for (const [name, sides] of sidesOf) {
      const dsl = bodyOf.get(name) ?? "";
      const binds = new Map<string, string>();
      for (const line of dsl.split("\n")) {
        const m = line.trim().match(/^let \$(\w+)\s*=\s*(.*)$/);
        if (m && !binds.has(m[1])) binds.set(m[1], m[2]);
      }
      for (const m of dsl.matchAll(/invoke:\s*(\w+)\(\s*([^,)]+)/g)) {
        const [, callee, rawTarget] = m;
        const target = rawTarget.trim();
        const bound = target.startsWith("$")
          ? binds.get(target.slice(1)) ?? ""
          : target;
        const calleeSides = sidesOf.get(callee);
        if (!calleeSides) {
          problems.push(`${name} → ${callee}: no such method`);
          continue;
        }
        let need: Side[];
        if (/^\d+$/.test(bound)) {
          need = ["kind"]; // a literal UID: every one in use is a kind
          try {
            await s.runtime.resolve(Number(bound), callee, [collectionUid]);
          } catch (e) {
            problems.push(
              `${name} → ${callee} on ${bound}: ${(e as Error).message}`,
            );
          }
        } else if (/^\$\w*kind\w*\.\$\w+\??$/i.test(bound)) {
          need = ["kind"]; // a kind given as a param
        } else if (target === "$self" || bound.startsWith("$entityUid")) {
          need = [...sides]; // the method's own target
        } else {
          need = ["individual"]; // made or found by the body, or an individual param
        }
        for (const side of need)
          if (!calleeSides.has(side))
            problems.push(
              `${name} → ${callee} (${target}): needs the ${side} side, wired ${[...calleeSides].join("+")}`,
            );
      }
    }
    expect(problems).toEqual([]);
  }, 120000);

  it("a kind's menu has the kind's methods; its individuals' menu has theirs", async () => {
    const own = await menu(CAR);
    expect(own).toEqual(
      expect.arrayContaining([
        "create",
        "addSynonym",
        "rename",
        "getSupertypes",
      ]),
    );
    expect(own).not.toContain("getDriver");
    expect(own).not.toContain("enterState");

    const theirs = await menu(CAR, true);
    expect(theirs).toEqual(
      expect.arrayContaining(["getDriver", "enterState", "rename"]),
    );
    expect(theirs).not.toContain("addSynonym");
    expect(theirs).not.toContain("create");

    expect(await menu(zephyrsCar)).toEqual(theirs);
  }, 30000);

  it("a method of the other side is refused, and the refusal says where it belongs", async () => {
    await expect(dryRun(CAR, "getDriver", {})).rejects.toThrow(
      /No method "getDriver" for a kind: it is a method of a kind's individuals/,
    );
    await expect(
      dryRun(zephyrsCar, "addSynonym", { phrase: named("auto") }),
    ).rejects.toThrow(
      `No method "addSynonym" for an individual: it is a method of a kind itself, not of its individuals. Entity ${zephyrsCar} is an individual; send it to its kind (${CAR}).`,
    );
    await expect(
      s.runtime.listMethods(zephyrsCar, [collectionUid], {
        forIndividuals: true,
      }),
    ).rejects.toThrow(/is an individual, so it has no individuals/);
  }, 30000);

  it("calls on kinds run, nested ones included, and Submit's check accepts them", async () => {
    const runs: [string, Awaited<ReturnType<typeof dryRun>>][] = [
      [
        "create on a kind",
        await dryRun(gadget, "create", {
          name: named("sprocket"),
          kindUid: gadget,
        }),
      ],
      [
        "createKind on state (Sightcone's set-goal)",
        await dryRun(STATE, "createKind", {
          name: named("goal state"),
          supertypeUid: STATE,
        }),
      ],
      [
        "createState on a kind of state (a goal, #1363)",
        await dryRun(mood, "createState", {
          name: named("calm wanted"),
          kindUid: mood,
        }),
      ],
      [
        "setOccurrenceBegin (openPeriod, findOrCreatePoint on kinds)",
        await dryRun(storm, "setOccurrenceBegin", { atMs: 1760000000000 }),
      ],
      [
        "enterState (classifies its state itself, #1338)",
        await dryRun(widget, "enterState", { stateKindUid: mood }),
      ],
      [
        "addSynonym (addAlias on the kind itself)",
        await dryRun(gadget, "addSynonym", { phrase: named("gizmo") }),
      ],
    ];
    for (const [what, dry] of runs) {
      expect([what, dry.wouldCreate.length > 0]).toEqual([what, true]);
      expect([what, dry.validation?.valid]).toEqual([what, true]);
    }
  }, 120000);

  it("Sightcone's set-goal runs as one script: a new state kind, a state nothing is in, its intention, its subject (#1363)", async () => {
    const INTENTION = 790700;
    const value = await pgPool.query(
      `SELECT lh_object_uid, collection_uid FROM facts
        WHERE rel_type_uid = 1726 AND rh_object_uid = $1 AND lh_object_name = 'active'
        ORDER BY fact_uid LIMIT 1`,
      [INTENTION],
    );
    const relation = await pgPool.query(
      `SELECT lh_object_uid FROM facts
        WHERE rel_type_uid = 1146 AND lh_object_name = 'intended being in state'
        ORDER BY fact_uid LIMIT 1`,
    );
    if (value.rows.length === 0 || relation.rows.length === 0) {
      throw new Error(
        "Content check: no intention value 'active' or no 'intended being in state' in the dev snapshot",
      );
    }
    const active = Number(value.rows[0].lh_object_uid);
    const intendedBeingInState = Number(relation.rows[0].lh_object_uid);

    const dry = await s.runtime.dryRunScript(
      [
        {
          let: "k",
          target: STATE,
          method: "createKind",
          args: { name: named("debt-free"), supertypeUid: STATE },
        },
        {
          let: "goal",
          target: "$k",
          method: "createState",
          args: { name: named("Be debt-free"), kindUid: "$k" },
        },
        {
          target: "$goal",
          method: "addQualifiedAspect",
          args: { aspectKindUid: INTENTION, qualificationUid: active },
        },
        {
          target: "$goal",
          method: "setIntendedSubject",
          args: { subjectUid: widget },
        },
      ],
      [collectionUid, Number(value.rows[0].collection_uid)],
      collectionUid,
      collectionUid,
    );
    expect(dry.failedStep).toBeUndefined();
    expect(dry.ok).toBe(true);
    expect(dry.validation?.valid).toBe(true);
    const rels = dry.wouldCreate.map((f) => Number(f.rel_type_uid));
    expect(rels).toEqual(
      expect.arrayContaining([1146, 1225, 1727, 5020, intendedBeingInState]),
    );
    expect(rels).not.toContain(5448);
  }, 120000);

  it("a method for both runs on a kind and on an individual", async () => {
    await expect(
      dryRun(gadget, "rename", { name: named("gadget renamed") }),
    ).resolves.toBeDefined();
    await expect(
      dryRun(widget, "rename", { name: named("widget renamed") }),
    ).resolves.toBeDefined();
    for (const uid of [gadget, widget])
      await expect(
        s.runtime.resolve(uid, "getDescriptions", [collectionUid]),
      ).resolves.toBeDefined();
  }, 60000);
});
