import { readFileSync } from "fs";
import { join } from "path";
import Redis from "ioredis";
import { Pool } from "pg";
import { tempUid, Uid } from "@relica/types";
import {
  CREATE_DENIED_MESSAGE,
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";
import { PushService } from "../../pull/push.service";
import { FactHandlers } from "../../websocket/handlers/fact.handlers";
import { PullHandlers } from "../../websocket/handlers/pull.handlers";

const PHYSICAL_OBJECT = "730044";
const ASPECT = "790229";
const DATE = "550571";
const TWO_DECIMALS = "928234";
const PERSON = "990010";
const COLLECTION_OF_IDEAS = "970178";
const PLURAL_THING = "1330";
const SPECIALIZES = "1146";
const CLASSIFIED = "1225";
const VALUE_OF = "1726";
const LINK = "5754";
const MEMBER = "1227";
const NOBODY = "1999999999";

const PHRASES: Record<Uid, string> = {
  [SPECIALIZES]: "is a specialization of",
  [CLASSIFIED]: "is classified as a",
  [VALUE_OF]: "is a qualification of",
  [LINK]: "",
};

const CHECK_SCRIPT = join(
  __dirname,
  "../../../../..",
  "docs/dev/defining-facts.check.sql",
);

type Row = Record<string, unknown>;
type Writes = Record<string, (fact: Row) => Promise<unknown>>;
type Changes = Record<string, (uid: Uid, changes: Row) => Promise<unknown>>;

const unavailable = (uid: Uid) => `${uid} is unavailable`;

async function answerOf(work: Promise<unknown>): Promise<string> {
  try {
    const result = (await work) as any;
    if (result?.success === false) {
      return result.validationErrors?.[0]?.message ?? result.message;
    }
    if (result?.failed?.length) return result.failed[0].error;
    if (result?.failedStep) return result.failedStep.message;
    if (result?.outcome === "refused") return result.reason;
    return "accepted";
  } catch (error) {
    return (error as Error).message;
  }
}

const every = (names: string[], answer: unknown) =>
  Object.fromEntries(names.map((name) => [name, answer]));

describe("who may define a public entity, E2E (#178)", () => {
  let pool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let facts: FactHandlers;
  let pull: PullHandlers;
  let alices: Uid;
  let bobs: Uid;
  let admins: Uid;
  let shared: Uid;
  let alice: DeleteScope;
  let bob: DeleteScope;
  let admin: DeleteScope;
  let widget: Uid;
  let otherAspect: Uid;
  let oneWidget: Uid;
  let sharedWidget: Uid;
  let hiddenKind: Uid;
  let days = 0;

  const client = null as any;
  const names = new Map<Uid, string>([
    [PHYSICAL_OBJECT, "physical object"],
    [ASPECT, "aspect"],
    [DATE, "date"],
    [TWO_DECIMALS, "rational number with two decimals"],
  ]);

  const kind = async (name: string, parentUid: Uid, collectionUid?: Uid) => {
    const { uid } = await mintKind(s.factService, {
      name,
      parentUid,
      parentName: names.get(parentUid),
      collectionUid,
    });
    names.set(uid, name);
    return uid;
  };

  const individual = async (
    name: string,
    kindUid: Uid,
    collectionUid?: Uid,
  ) => {
    const { uid } = await mintIndividual(s.factService, {
      name,
      kindUid,
      kindName: names.get(kindUid),
      collectionUid,
    });
    names.set(uid, name);
    return uid;
  };

  const fact = (
    lh: Uid,
    rel: Uid,
    rh: Uid,
    collection_uid: Uid | null = bobs,
  ) => ({
    lh_object_uid: lh,
    lh_object_name: names.get(lh) ?? "",
    rel_type_uid: rel,
    rel_type_name: PHRASES[rel],
    rh_object_uid: rh,
    rh_object_name: names.get(rh) ?? "",
    collection_uid,
  });

  const insert = async (row: ReturnType<typeof fact>) => {
    const [stored] = await insertFacts(s.factService, [row as any]);
    return stored.fact_uid as Uid;
  };

  const createsAs = (callerScope: DeleteScope): Writes => ({
    "fact:create": (row) =>
      facts.handleFactCreate({ ...row, callerScope } as any, client),
    "fact:submitFact": (row) =>
      facts.handleFactSubmitFact({ ...row, callerScope } as any, client),
    "fact:submitBatch": (row) =>
      facts.handleFactSubmitBatch({ facts: [row], callerScope }, client),
    "fact:relateByTriple": (row) =>
      facts.handleRelateByTriple({ ...row, callerScope } as any, client),
    "push:persist, new": (row) =>
      pull.handlePushPersist(
        { drafts: [{ fact_uid: tempUid(50), ...row } as any], callerScope },
        client,
      ),
  });

  const updatesAs = (callerScope: DeleteScope): Changes => ({
    "fact:update": (uid, changes) =>
      facts.handleFactUpdate(
        { fact_uid: uid, ...changes, callerScope },
        client,
      ),
    "fact:upsert": (uid, changes) =>
      facts.handleFactUpsert(
        { fact_uid: uid, ...changes, callerScope },
        client,
      ),
    "fact:upsertBatch": (uid, changes) =>
      facts.handleFactUpsertBatch(
        { updates: [{ fact_uid: uid, ...changes }], callerScope },
        client,
      ),
    "push:persist, existing": (uid, changes) =>
      pull.handlePushPersist(
        { drafts: [{ fact_uid: uid, ...changes }], callerScope },
        client,
      ),
  });

  const answers = async (
    routes: Writes,
    row: () => Row | Promise<Row>,
  ): Promise<Record<string, string>> => {
    const found: Record<string, string> = {};
    for (const [route, write] of Object.entries(routes)) {
      found[route] = await answerOf(write(await row()));
    }
    return found;
  };

  const updateAnswers = async (
    routes: Changes,
    stored: () => Promise<Uid>,
    changes: Row,
  ) => {
    const found: Record<string, string> = {};
    for (const [route, write] of Object.entries(routes)) {
      found[route] = await answerOf(write(await stored(), changes));
    }
    return found;
  };

  const persist = (drafts: Row[], callerScope: DeleteScope) =>
    pull.handlePushPersist(
      {
        drafts: drafts.map((draft, i) => ({
          fact_uid: tempUid(80 + i),
          ...draft,
        })) as any,
        callerScope,
      },
      client,
    );

  const whatAliceSees = async (
    kindUid = widget,
    individualUid = oneWidget,
  ) => ({
    lineage: await s.cacheService.lineageOf(kindUid),
    category: await s.gellishBaseService.getCategory(
      kindUid,
      alice.visibleCollections,
    ),
    methods: (
      await s.runtime.listMethods(individualUid, alice.visibleCollections)
    ).map(({ name }) => name),
  });

  const definitionsOf = async (uid: Uid) =>
    (
      await pool.query(
        `SELECT rel_type_uid AS rel, rh_object_uid AS rh, collection_uid AS collection
           FROM facts
          WHERE lh_object_uid = $1 AND rel_type_uid IN ('1146', '1225', '1726')
          ORDER BY length(fact_uid), fact_uid`,
        [uid],
      )
    ).rows;

  const aDay = () => {
    days += 1;
    const dd = String(days).padStart(2, "0");
    const uid = `290203${dd}`;
    names.set(uid, `03/${dd}/2902`);
    return uid;
  };

  const aNumber = () => {
    days += 1;
    const uid = `#8264${100 + days}E-2`;
    names.set(uid, `8264${100 + days}`.replace(/(\d\d)$/, ".$1"));
    return uid;
  };

  beforeAll(async () => {
    pool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    facts = new FactHandlers(s.factService, s.gellishBaseService);
    pull = new PullHandlers(
      null as any,
      new PushService(
        (s.factService as any).uidService,
        s.factService,
        s.graphService,
      ),
    );
    const uidOf = async (name: string, rel: Uid) =>
      (
        await pool.query(
          "SELECT lh_object_uid AS uid FROM facts WHERE lh_object_name = $1 AND rel_type_uid = $2 AND collection_uid IS NULL",
          [name, rel],
        )
      ).rows[0].uid as Uid;
    const collectionKind = await uidOf(
      "personal collection of facts",
      SPECIALIZES,
    );
    const group = await uidOf("public fact collections", CLASSIFIED);
    const collection = (name: string) => individual(name, collectionKind);
    alices = await collection("fx Alice's facts");
    bobs = await collection("fx Bob's facts");
    admins = await collection("fx the admin's facts");
    shared = await collection("fx shared facts");
    await insertFacts(s.factService, [
      {
        lh_object_uid: shared,
        rel_type_uid: MEMBER,
        rel_type_name: "is an element of",
        rh_object_uid: group,
        rh_object_name: "public fact collections",
        collection_uid: null,
      },
    ]);

    const publicCollections = await s.entityRetrieval.getPublicCollectionUids();
    expect(publicCollections).toContain(shared);
    const callerOf = (own: Uid, isAdmin = false): DeleteScope => ({
      visibleCollections: [...publicCollections, own],
      writableCollections: [own],
      defaultCollectionId: own,
      isAdmin,
    });
    alice = callerOf(alices);
    bob = callerOf(bobs);
    admin = callerOf(admins, true);

    widget = await kind("fx widget", ASPECT);
    otherAspect = await kind("fx other aspect", ASPECT);
    oneWidget = await individual("fx one widget", widget);
    sharedWidget = await kind("fx shared widget", ASPECT, shared);
    hiddenKind = await kind("fx hidden kind", PHYSICAL_OBJECT, alices);

    for (const kindUid of [widget, sharedWidget]) {
      await defineFixtureMethod(s.author, {
        name: "fx_reparent",
        kindUid,
        isStatic: true,
        params: [{ name: "toUid", type: "uid", required: true }],
        dsl: [
          "let $self = $entityUid.$entityName",
          "let $to = $toUid.$toName",
          "$self > 1146 > $to",
          "return $self",
        ].join("\n"),
      });
    }
  }, 60000);

  afterAll(async () => {
    await s?.graphService?.onModuleDestroy();
    await pool?.end();
    redis?.disconnect();
  });

  it("refuses a user's private supertype on a public kind and leaves another user's lineage, category and methods unchanged", async () => {
    const before = await whatAliceSees();
    expect(before.category).toBe("aspect");

    const answer = await answerOf(
      createsAs(bob)["fact:submitBatch"](
        fact(widget, SPECIALIZES, PHYSICAL_OBJECT),
      ),
    );

    expect({ answer, sees: await whatAliceSees() }).toEqual({
      answer: CREATE_DENIED_MESSAGE,
      sees: before,
    });
  });

  it("lets a user define a kind under several public kinds and classify their own individuals", async () => {
    names.set(tempUid(1), "fx Bob's widget");
    names.set(tempUid(2), "fx Bob's one");
    const result: any = await facts.handleFactSubmitBatch(
      {
        facts: [
          fact(tempUid(1), SPECIALIZES, widget),
          fact(tempUid(1), SPECIALIZES, otherAspect),
          fact(tempUid(2), CLASSIFIED, tempUid(1)),
        ],
        callerScope: bob,
      },
      client,
    );
    expect(result.facts).toHaveLength(3);
    const mine = result.facts[0].lh_object_uid as Uid;
    const one = result.facts[2].lh_object_uid as Uid;
    names.set(mine, "fx Bob's widget");
    names.set(one, "fx Bob's one");

    expect([
      await answerOf(
        createsAs(bob)["fact:submitFact"](
          fact(mine, SPECIALIZES, sharedWidget),
        ),
      ),
      await answerOf(
        createsAs(bob)["fact:submitFact"](fact(one, CLASSIFIED, widget)),
      ),
    ]).toEqual(["accepted", "accepted"]);
  });

  it("lets an admin add a public supertype to a public kind in a public collection", async () => {
    const target = await kind("fx admin's target", ASPECT);
    expect(
      await answerOf(
        createsAs(admin)["fact:submitBatch"](
          fact(target, SPECIALIZES, widget, shared),
        ),
      ),
    ).toBe("accepted");
    expect(await s.cacheService.lineageOf(target)).toContain(widget);
  });

  const publicPair = async () => {
    const publicKind = await kind("fx public kind", ASPECT, shared);
    return {
      publicKind,
      publicOne: await individual("fx public one", publicKind, shared),
    };
  };

  it("refuses an admin's private definition of a public kind", async () => {
    const routes = createsAs(admin);
    const targets: Uid[] = [];
    const found = await answers(routes, async () => {
      const { publicKind } = await publicPair();
      targets.push(publicKind);
      return fact(publicKind, SPECIALIZES, PHYSICAL_OBJECT, admins);
    });
    expect(found).toEqual(
      every(
        Object.keys(routes),
        expect.stringMatching(
          /^Definition refused: .*"fx public kind".*public/,
        ),
      ),
    );
    for (const target of targets) {
      expect(await definitionsOf(target)).toHaveLength(1);
    }
  });

  it("refuses a public kind a private parent and a public individual a private kind", async () => {
    const secret = await kind("fx admin's secret", ASPECT, admins);
    const routes = createsAs(admin);
    for (const [rel, end] of [
      [SPECIALIZES, "publicKind"],
      [VALUE_OF, "publicKind"],
      [CLASSIFIED, "publicOne"],
    ] as const) {
      const targets: Uid[] = [];
      expect(
        await answers(routes, async () => {
          const target = (await publicPair())[end];
          targets.push(target);
          return fact(target, rel, secret, shared);
        }),
      ).toEqual(
        every(
          Object.keys(routes),
          expect.stringMatching(
            /^Definition refused: .*"fx admin's secret".*public/,
          ),
        ),
      );
      for (const target of targets) {
        expect(await definitionsOf(target)).toHaveLength(1);
      }
    }
  });

  it("refuses a definition of a public entity on every create route", async () => {
    const routes = createsAs(bob);
    const found: Record<string, unknown> = {};
    const seen: unknown[] = [];
    const cases = {
      "a supertype": ["publicKind", SPECIALIZES, PHYSICAL_OBJECT],
      "a kind it is a value of": ["publicKind", VALUE_OF, otherAspect],
      "a classification": ["publicOne", CLASSIFIED, otherAspect],
    } as const;
    for (const [name, [end, rel, rh]] of Object.entries(cases)) {
      const pairs: Awaited<ReturnType<typeof publicPair>>[] = [];
      found[name] = await answers(routes, async () => {
        const pair = await publicPair();
        pairs.push(pair);
        return fact(pair[end], rel, rh);
      });
      for (const { publicKind, publicOne } of pairs) {
        seen.push(await whatAliceSees(publicKind, publicOne));
      }
    }
    expect(found).toEqual(
      every(
        Object.keys(cases),
        every(Object.keys(routes), CREATE_DENIED_MESSAGE),
      ),
    );
    const { publicKind, publicOne } = await publicPair();
    const untouched = await whatAliceSees(publicKind, publicOne);
    for (const sees of seen) {
      expect(sees).toEqual({
        ...untouched,
        lineage: [expect.any(String), ...untouched.lineage.slice(1)],
      });
    }
  });

  it("refuses an update that makes or moves a definition of a public entity on every update route", async () => {
    const before = await whatAliceSees();
    const bobsRoutes = updatesAs(bob);
    const secondSupertype = async () =>
      insert(
        fact(await kind("fx Bob's kind", ASPECT, bobs), SPECIALIZES, widget),
      );
    const asDefinition = {
      rel_type_uid: SPECIALIZES,
      rel_type_name: PHRASES[SPECIALIZES],
    };
    const linked: Uid[] = [];
    for (let i = 0; i < Object.keys(bobsRoutes).length; i += 1) {
      const target = await kind(`fx link ${i}`, PHYSICAL_OBJECT);
      linked.push(await insert(fact(widget, LINK, target)));
    }

    expect({
      relation: await updateAnswers(
        bobsRoutes,
        async () => linked.shift()!,
        asDefinition,
      ),
      "left side": await updateAnswers(bobsRoutes, secondSupertype, {
        lh_object_uid: otherAspect,
        lh_object_name: "fx other aspect",
      }),
    }).toEqual({
      relation: every(Object.keys(bobsRoutes), UPDATE_DENIED_MESSAGE),
      "left side": every(Object.keys(bobsRoutes), UPDATE_DENIED_MESSAGE),
    });
    expect(await whatAliceSees()).toEqual(before);

    const adminsRoutes = updatesAs(admin);
    const twiceDefined = async () =>
      insert(
        fact(
          await kind("fx twice defined", ASPECT, shared),
          SPECIALIZES,
          widget,
          shared,
        ),
      );
    expect(
      await updateAnswers(adminsRoutes, twiceDefined, {
        collection_uid: admins,
      }),
    ).toEqual(
      every(
        Object.keys(adminsRoutes),
        expect.stringMatching(/^Definition refused: .*public/),
      ),
    );
  });

  it("refuses two updates that only together define a public entity", async () => {
    const before = await whatAliceSees();
    const mine = await kind("fx Bob's other kind", ASPECT, bobs);
    const uid = await insert(fact(mine, LINK, PHYSICAL_OBJECT));

    const result = await facts.handleFactUpsertBatch(
      {
        updates: [
          {
            fact_uid: uid,
            lh_object_uid: widget,
            lh_object_name: "fx widget",
          },
          {
            fact_uid: uid,
            rel_type_uid: SPECIALIZES,
            rel_type_name: PHRASES[SPECIALIZES],
          },
        ],
        callerScope: bob,
      },
      client,
    );

    expect(result.failed).toEqual([
      { fact_uid: uid, error: UPDATE_DENIED_MESSAGE },
    ]);
    expect(await whatAliceSees()).toEqual(before);
  });

  it("refuses persisted drafts that would leave a public entity under a private one", async () => {
    names.set(tempUid(1), "fx new parent");
    names.set(tempUid(2), "fx new child");
    const target = await kind("fx persisted target", ASPECT, shared);
    const existing = await insert(fact(target, SPECIALIZES, widget, shared));
    const before = await definitionsOf(target);
    const parent = fact(tempUid(1), SPECIALIZES, ASPECT, admins);
    const refused = expect.stringMatching(
      /^Definition refused: .*"fx new parent".*public/,
    );
    const calls: Record<string, Row[]> = {
      "a stored kind": [parent, fact(target, SPECIALIZES, tempUid(1), shared)],
      "a stored kind, first": [
        fact(target, SPECIALIZES, tempUid(1), shared),
        parent,
      ],
      "a new kind, first": [
        fact(tempUid(2), SPECIALIZES, tempUid(1), shared),
        parent,
      ],
      "an update": [
        parent,
        {
          ...fact(target, SPECIALIZES, tempUid(1), shared),
          fact_uid: existing,
        },
      ],
    };
    const found: Record<string, string> = {};
    for (const [name, drafts] of Object.entries(calls)) {
      found[name] = await answerOf(persist(drafts, admin));
    }
    expect(found).toEqual(every(Object.keys(calls), refused));
    expect(await definitionsOf(target)).toEqual(before);
  });

  it("writes an admin's public drafts that rest on each other, child first", async () => {
    names.set(tempUid(1), "fx public parent");
    names.set(tempUid(2), "fx public child");
    const result = await persist(
      [
        fact(tempUid(2), SPECIALIZES, tempUid(1), shared),
        fact(tempUid(1), SPECIALIZES, ASPECT, shared),
      ],
      admin,
    );
    expect(result.failed).toEqual([]);
    const [child, parent] = result.created;
    expect(await s.cacheService.lineageOf(child.lh_object_uid)).toEqual(
      expect.arrayContaining([parent.lh_object_uid, ASPECT]),
    );
  });

  it("refuses a method that defines a public entity, in an invoke, both dry runs and a script commit", async () => {
    const before = await whatAliceSees();
    const params = { toUid: PHYSICAL_OBJECT };
    const visible = () => [...bob.visibleCollections];
    const runs: Record<string, (target: Uid) => Promise<unknown>> = {
      "dry run": (target) =>
        s.runtime.dryRunInvoke(
          target,
          "fx_reparent",
          params,
          visible(),
          bobs,
          bobs,
        ),
      "script dry run": (target) =>
        s.runtime.dryRunScript(
          [{ target, method: "fx_reparent", args: params }] as any,
          visible(),
          bobs,
          bobs,
        ),
      "script commit": (target) =>
        s.runtime.commitScript(
          [{ target, method: "fx_reparent", args: params }] as any,
          "no key",
          visible(),
          bobs,
          bobs,
        ),
      invoke: (target) =>
        s.runtime.invoke(target, "fx_reparent", params, visible(), bobs, bobs),
    };
    const found: Record<string, string[]> = {};
    for (const [name, run] of Object.entries(runs)) {
      found[name] = [
        await answerOf(run(sharedWidget)),
        await answerOf(run(widget)),
      ];
    }
    expect(found).toEqual(
      every(Object.keys(runs), [
        CREATE_DENIED_MESSAGE,
        expect.stringMatching(/methods can't change the library/),
      ]),
    );
    expect(await whatAliceSees()).toEqual(before);
    expect(await s.cacheService.lineageOf(sharedWidget)).not.toContain(
      PHYSICAL_OBJECT,
    );
  });

  it("lets a second user write the canonical definition of a date and a number", async () => {
    const routes = createsAs(bob);
    for (const [make, rel, rh] of [
      [aDay, CLASSIFIED, DATE],
      [aNumber, VALUE_OF, TWO_DECIMALS],
    ] as const) {
      expect(
        await answers(routes, async () => {
          const uid = make();
          await insert(fact(uid, rel, rh, alices));
          return fact(uid, rel, rh);
        }),
      ).toEqual(every(Object.keys(routes), "accepted"));
    }
  });

  it("refuses a user any other definition of a date or a number, used by others or not", async () => {
    const routes = createsAs(bob);
    const cases = [
      { make: aDay, own: [CLASSIFIED, DATE], other: CLASSIFIED },
      { make: aNumber, own: [VALUE_OF, TWO_DECIMALS], other: VALUE_OF },
      { make: aNumber, own: [VALUE_OF, TWO_DECIMALS], other: SPECIALIZES },
    ] as const;
    for (const { make, own, other } of cases) {
      for (const used of [true, false]) {
        const uid = make();
        if (used) await insert(fact(uid, own[0], own[1], alices));
        expect(
          await answers(routes, () => fact(uid, other, otherAspect)),
        ).toEqual(every(Object.keys(routes), CREATE_DENIED_MESSAGE));
      }
    }
  });

  it("answers a hidden and a nonexistent UID alike on either side of a defining fact", async () => {
    const mine = await kind("fx Bob's third kind", ASPECT, bobs);
    const routes = createsAs(bob);
    for (const uid of [hiddenKind, NOBODY]) {
      for (const row of [
        fact(uid, SPECIALIZES, PHYSICAL_OBJECT),
        fact(widget, SPECIALIZES, uid),
        fact(mine, SPECIALIZES, uid),
      ]) {
        expect(await answers(routes, () => row)).toEqual(
          every(Object.keys(routes), unavailable(uid)),
        );
      }
    }
  });

  it("refuses an update into a defining fact whose stored ends the caller can't see", async () => {
    const routes = updatesAs(bob);
    const asDefinition = {
      rel_type_uid: SPECIALIZES,
      rel_type_name: PHRASES[SPECIALIZES],
    };
    for (const uid of [hiddenKind, NOBODY]) {
      for (const ends of [
        async () =>
          [uid, await kind("fx Bob's right side", ASPECT, bobs)] as const,
        async () =>
          [await kind("fx Bob's left side", ASPECT, bobs), uid] as const,
      ]) {
        expect(
          await updateAnswers(
            routes,
            async () => {
              const [lh, rh] = await ends();
              return insert(fact(lh, LINK, rh));
            },
            asDefinition,
          ),
        ).toEqual(every(Object.keys(routes), unavailable(uid)));
      }
    }
  });

  it("accepts what setup writes while no collection is public", async () => {
    const loaded = (
      await pool.query(
        "SELECT DISTINCT collection_uid AS uid FROM facts WHERE collection_uid IS NOT NULL",
      )
    ).rows.map((row) => row.uid as Uid);
    const found = await s.graphService.runRolledBack(async () => {
      await s.graphService.execWriteQuery(
        "UPDATE facts SET rel_type_uid = '4730' WHERE rel_type_uid = '1227'",
        [],
      );
      expect(await s.entityRetrieval.getPublicCollectionUids()).toEqual([]);
      const write = (name: string, rel: Uid, rh: Uid, rhName: string) =>
        answerOf(
          facts.handleFactCreate(
            {
              lh_object_uid: tempUid(1),
              lh_object_name: name,
              rel_type_uid: rel,
              rel_type_name: PHRASES[rel],
              rh_object_uid: rh,
              rh_object_name: rhName,
              collection_uid: null,
              callerScope: {
                visibleCollections: loaded,
                writableCollections: [],
                isAdmin: true,
              },
            } as any,
            client,
          ),
        );
      return [
        await write(
          "fx personal collection",
          SPECIALIZES,
          COLLECTION_OF_IDEAS,
          "collection of ideas",
        ),
        await write(
          "fx public collections",
          CLASSIFIED,
          PLURAL_THING,
          "plural individual thing",
        ),
      ];
    });
    expect(found).toEqual(["accepted", "accepted"]);
  });

  it("accepts the person signup writes", async () => {
    const answer = await answerOf(
      facts.handleFactCreate(
        {
          lh_object_uid: tempUid(1),
          lh_object_name: "fx newcomer",
          rel_type_uid: CLASSIFIED,
          rel_type_name: PHRASES[CLASSIFIED],
          rh_object_uid: PERSON,
          rh_object_name: "person",
          collection_uid: bobs,
          callerScope: {
            visibleCollections: [bobs],
            writableCollections: [bobs],
            isAdmin: false,
          },
        } as any,
        client,
      ),
    );
    expect(answer).toBe("accepted");
  });

  it("the check script prints nothing on a clean graph and lists planted private definitions, a number's under another kind included, but no canonical date or number", async () => {
    const script = readFileSync(CHECK_SCRIPT, "utf8");
    const listed = async () =>
      ((await pool.query(script)).rows as { fact_uid: Uid }[])
        .map((row) => row.fact_uid)
        .sort();
    expect(await listed()).toEqual([]);

    const planted = [
      await insert(fact(widget, SPECIALIZES, PHYSICAL_OBJECT)),
      await insert(fact(oneWidget, CLASSIFIED, otherAspect)),
    ];
    const onlyAlices: DeleteScope = {
      visibleCollections: [alices],
      writableCollections: [alices],
      isAdmin: false,
    };
    for (const [uid, rel, rh] of [
      [aDay(), CLASSIFIED, DATE],
      [aNumber(), VALUE_OF, TWO_DECIMALS],
    ] as const) {
      await insert(fact(uid, rel, rh, shared));
      expect(
        await answerOf(
          facts.handleFactCreate(
            { ...fact(uid, rel, rh, alices), callerScope: onlyAlices } as any,
            client,
          ),
        ),
      ).toBe("accepted");
      planted.push(await insert(fact(uid, rel, otherAspect, alices)));
    }

    expect(await listed()).toEqual(planted.sort());
  });
});
