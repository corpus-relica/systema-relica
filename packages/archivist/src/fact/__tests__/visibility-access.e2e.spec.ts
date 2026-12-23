import Redis from "ioredis";
import { Pool } from "pg";
import { tempUid, Uid } from "@relica/types";
import { DeleteScope } from "@relica/websocket-contracts";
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
const ANYTHING = "730000";
const RELATION = "2850";
const DATE = "550571";
const TWO_DECIMALS = "928234";
const PERSON = "990010";
const CLASSIFIED = "1225";
const SPECIALIZES = "1146";
const VALUE_OF = "1726";
const SYNONYM = "1981";
const LINK = "5754";
const COLLECTION_OF_IDEAS = "970178";
const PLURAL_THING = "1330";
const MEMBER = "1227";
const NOBODY = "1999999999";

type Row = Record<string, unknown>;
type Route = (fact: Row) => Promise<unknown>;

const unavailable = (uid: Uid) => `${uid} is unavailable`;

async function answerOf(work: Promise<unknown>): Promise<string> {
  try {
    const result = (await work) as any;
    if (result?.success === false) {
      return result.validationErrors?.[0]?.message ?? result.message;
    }
    if (result?.failed?.length) return result.failed[0].error;
    return "accepted";
  } catch (error) {
    return (error as Error).message;
  }
}

describe("a fact names only what its writer can see, E2E (#190)", () => {
  let pool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let facts: FactHandlers;
  let pull: PullHandlers;
  let bobs: Uid;
  let bob: DeleteScope;
  let kind: Uid;
  let otherKind: Uid;
  let publicThing: Uid;
  let hiddenKind: Uid;
  let hiddenThing: Uid;
  let hiddenRelation: Uid;
  let bobsThing: Uid;
  let alices: Uid;
  let day = 0;

  const client = null as any;

  const thing = async (collectionUid: Uid | undefined, name = "fx thing") =>
    (
      await mintIndividual(s.factService, {
        name,
        kindUid: kind,
        kindName: "fx kind",
        collectionUid,
      })
    ).uid;

  const classified = (lh: Uid, rh: Uid, rhName: string): Row => ({
    lh_object_uid: lh,
    lh_object_name: "fx thing",
    rel_type_uid: CLASSIFIED,
    rel_type_name: "is classified as a",
    rh_object_uid: rh,
    rh_object_name: rhName,
  });

  const stored = async (row: Row = {}) => {
    const [fact] = await insertFacts(s.factService, [
      {
        ...(classified(await thing(bobs), otherKind, "fx other kind") as any),
        collection_uid: bobs,
        ...row,
      },
    ]);
    return fact.fact_uid as Uid;
  };

  const creates: Record<string, Route> = {
    "fact:create": (fact) =>
      facts.handleFactCreate(
        { ...fact, collection_uid: bobs, callerScope: bob } as any,
        client,
      ),
    "fact:submitFact": (fact) =>
      facts.handleFactSubmitFact(
        { ...fact, collection_uid: bobs, callerScope: bob } as any,
        client,
      ),
    "fact:submitBatch": (fact) =>
      facts.handleFactSubmitBatch(
        { facts: [{ ...fact, collection_uid: bobs }], callerScope: bob },
        client,
      ),
    "fact:relateByTriple": (fact) =>
      facts.handleRelateByTriple(
        { ...fact, collection_uid: bobs, callerScope: bob },
        client,
      ),
    "push:persist, new": (fact) =>
      pull.handlePushPersist(
        {
          drafts: [
            { fact_uid: tempUid(50), ...fact, collection_uid: bobs } as any,
          ],
          callerScope: bob,
        },
        client,
      ),
  };

  const updates: Record<string, (uid: Uid, changes: Row) => Promise<unknown>> =
    {
      "fact:update": (uid, changes) =>
        facts.handleFactUpdate(
          { fact_uid: uid, ...changes, callerScope: bob },
          client,
        ),
      "fact:upsert": (uid, changes) =>
        facts.handleFactUpsert(
          { fact_uid: uid, ...changes, callerScope: bob },
          client,
        ),
      "fact:upsertBatch": (uid, changes) =>
        facts.handleFactUpsertBatch(
          { updates: [{ fact_uid: uid, ...changes }], callerScope: bob },
          client,
        ),
      "push:persist, existing": (uid, changes) =>
        pull.handlePushPersist(
          { drafts: [{ fact_uid: uid, ...changes }], callerScope: bob },
          client,
        ),
    };

  const bobsFactsNaming = async (uid: Uid) =>
    Number(
      (
        await pool.query(
          `SELECT count(*) FROM facts WHERE collection_uid = $1
            AND $2 IN (lh_object_uid, rel_type_uid, rh_object_uid)`,
          [bobs, uid],
        )
      ).rows[0].count,
    );

  const everyRoute = (names: string[], answer: string) =>
    Object.fromEntries(names.map((name) => [name, answer]));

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
    const collectionKind = (
      await pool.query(
        "SELECT lh_object_uid AS uid FROM facts WHERE lh_object_name = 'personal collection of facts' AND rel_type_uid = '1146'",
      )
    ).rows[0].uid;
    const collection = async (name: string) =>
      (
        await mintIndividual(s.factService, {
          name,
          kindUid: collectionKind,
          kindName: "personal collection of facts",
        })
      ).uid;
    alices = await collection("fx Alice's facts");
    bobs = await collection("fx Bob's facts");
    bob = {
      visibleCollections: [
        ...(await s.entityRetrieval.getPublicCollectionUids()),
        bobs,
      ],
      writableCollections: [bobs],
      defaultCollectionId: bobs,
      isAdmin: false,
    };

    const kindNamed = async (
      name: string,
      parentUid: Uid,
      collectionUid?: Uid,
    ) =>
      (await mintKind(s.factService, { name, parentUid, collectionUid })).uid;
    kind = await kindNamed("fx kind", PHYSICAL_OBJECT);
    otherKind = await kindNamed("fx other kind", PHYSICAL_OBJECT);
    hiddenKind = await kindNamed("fx hidden kind", PHYSICAL_OBJECT, alices);
    hiddenRelation = await kindNamed("fx hidden relation", RELATION, alices);
    publicThing = await thing(undefined, "fx public thing");
    hiddenThing = await thing(alices);
    bobsThing = await thing(bobs, "fx Bob's thing");

    await defineFixtureMethod(s.author, {
      name: "fx_classify",
      kindUid: kind,
      params: [{ name: "kindUid", type: "uid", required: true }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $kind = $kindUid.$kindName",
        "$self > 1225 > $kind",
        "return $self",
      ].join("\n"),
    });
    await defineFixtureMethod(s.author, {
      name: "fx_intern",
      kindUid: kind,
      params: [{ name: "label", type: "string", required: true }],
      dsl: [
        `let $kind = ${otherKind}`,
        "let $thing = findOrNew($label, 1225, $kind)",
        "let $known = query: $thing > =1225 > *",
        "if: $known not_exists",
        "  $thing > 1225 > $kind",
        "return $thing",
      ].join("\n"),
    });
  }, 60000);

  afterAll(async () => {
    await s?.graphService?.onModuleDestroy();
    await pool?.end();
    redis?.disconnect();
  });

  it("refuses a hidden thing on every create route", async () => {
    const answers: Record<string, string> = {};
    for (const [route, write] of Object.entries(creates)) {
      answers[route] = await answerOf(
        write(classified(await thing(bobs), hiddenKind, "fx hidden kind")),
      );
    }
    expect(answers).toEqual(
      everyRoute(Object.keys(creates), unavailable(hiddenKind)),
    );
    expect(await bobsFactsNaming(hiddenKind)).toBe(0);
  });

  it("refuses a hidden thing on every update route", async () => {
    const answers: Record<string, string> = {};
    for (const [route, write] of Object.entries(updates)) {
      answers[route] = await answerOf(
        write(await stored(), {
          rh_object_uid: hiddenKind,
          rh_object_name: "fx hidden kind",
        }),
      );
    }
    expect(answers).toEqual(
      everyRoute(Object.keys(updates), unavailable(hiddenKind)),
    );
    expect(await bobsFactsNaming(hiddenKind)).toBe(0);
  });

  it("checks every column that names a thing", async () => {
    const hidden: Record<string, Uid> = {
      lh_object_uid: hiddenThing,
      rel_type_uid: hiddenRelation,
      rh_object_uid: hiddenKind,
      lh_role_uid: hiddenKind,
      rh_role_uid: hiddenKind,
      uom_uid: hiddenThing,
      lh_context_uid: hiddenThing,
      validity_context_uid: hiddenThing,
      valid_ctx_uid: hiddenThing,
      language_uid: hiddenThing,
    };
    const created: Record<string, string> = {};
    const updated: Record<string, string> = {};
    const expected: Record<string, string> = {};
    for (const [column, uid] of Object.entries(hidden)) {
      expected[column] = unavailable(uid);
      created[column] = await answerOf(
        creates["fact:create"]({
          ...classified(await thing(bobs), otherKind, "fx other kind"),
          [column]: uid,
        }),
      );
      if (column === "valid_ctx_uid") continue;
      updated[column] = await answerOf(
        updates["fact:update"](await stored(), { [column]: uid }),
      );
    }
    expect(created).toEqual(expected);
    const { valid_ctx_uid, ...columns } = expected;
    expect(updated).toEqual(columns);
  });

  it("answers a hidden and a nonexistent UID alike on every route", async () => {
    const answers: Record<string, string[]> = {};
    const expected: Record<string, string[]> = {};
    for (const uid of [hiddenKind, NOBODY]) {
      for (const [route, write] of Object.entries(creates)) {
        (expected[route] ??= []).push(unavailable(uid));
        (answers[route] ??= []).push(
          await answerOf(write(classified(await thing(bobs), uid, "x"))),
        );
      }
      for (const [route, write] of Object.entries(updates)) {
        (expected[route] ??= []).push(unavailable(uid));
        (answers[route] ??= []).push(
          await answerOf(write(await stored(), { rh_object_uid: uid })),
        );
      }
    }
    expect(answers).toEqual(expected);

    const literal: Record<string, string> = {};
    for (const [route, write] of Object.entries(updates)) {
      literal[route] = await answerOf(
        write(await stored(), { uom_uid: tempUid(5) }),
      );
    }
    literal["fact:relateByTriple"] = await answerOf(
      creates["fact:relateByTriple"](
        classified(bobsThing, tempUid(5), "fx kind"),
      ),
    );
    expect(literal).toEqual(
      everyRoute(Object.keys(literal), unavailable(tempUid(5))),
    );
  });

  it("fact:submitBatch and fact:validateBatch answer an unavailable thing per fact, with its index and field", async () => {
    const batch = [
      classified(await thing(bobs), otherKind, "fx other kind"),
      classified(await thing(bobs), hiddenKind, "x"),
      classified(NOBODY, otherKind, "fx other kind"),
    ].map((fact) => ({ ...fact, collection_uid: bobs }));
    const submitted = await facts.handleFactSubmitBatch(
      { facts: batch, callerScope: bob },
      client,
    );
    const checked = await facts.handleFactValidateBatch(
      { facts: batch, visibleCollections: bob.visibleCollections },
      client,
    );
    const reasons = [
      { index: 1, field: "rh", message: unavailable(hiddenKind) },
      { index: 2, field: "lh", message: unavailable(NOBODY) },
    ];
    for (const answer of [submitted, checked] as any[]) {
      expect(answer.message).toBe(
        "Batch validation failed: 2 of 3 facts failed validation",
      );
      expect(
        answer.validationErrors.map(({ index, field, message }: any) => ({
          index,
          field,
          message,
        })),
      ).toEqual(reasons);
    }
  });

  it("refuses a method that writes about a hidden thing, in an invoke, both dry runs and a script commit", async () => {
    const steps = (uid: Uid) => [
      { target: bobsThing, method: "fx_classify", args: { kindUid: uid } },
    ];
    const caller = [bob.visibleCollections, bobs, bobs] as const;
    const runs: Record<string, (uid: Uid) => Promise<string>> = {
      "dry run": (uid) =>
        answerOf(
          s.runtime.dryRunInvoke(
            bobsThing,
            "fx_classify",
            { kindUid: uid },
            [...caller[0]],
            caller[1],
            caller[2],
          ),
        ),
      "script dry run": async (uid) => {
        const run = await s.runtime.dryRunScript(
          steps(uid) as any,
          [...caller[0]],
          caller[1],
          caller[2],
        );
        return run.failedStep?.message ?? "accepted";
      },
      "script commit": async (uid) => {
        const run: any = await s.runtime.commitScript(
          steps(uid) as any,
          "no key",
          [...caller[0]],
          caller[1],
          caller[2],
        );
        return run.failedStep?.message ?? run.reason;
      },
      invoke: (uid) =>
        answerOf(
          s.runtime.invoke(
            bobsThing,
            "fx_classify",
            { kindUid: uid },
            [...caller[0]],
            caller[1],
            caller[2],
          ),
        ),
    };
    for (const uid of [hiddenKind, NOBODY]) {
      const answers: Record<string, string> = {};
      for (const [name, run] of Object.entries(runs)) {
        answers[name] = await run(uid);
      }
      expect(answers).toEqual(everyRoute(Object.keys(runs), unavailable(uid)));
    }
    expect(await bobsFactsNaming(hiddenKind)).toBe(0);
  });

  it("findOrNew finds only what the caller can see", async () => {
    const named = async (collectionUid: Uid) =>
      (
        await mintIndividual(s.factService, {
          name: "fx shared name",
          kindUid: otherKind,
          kindName: "fx other kind",
          collectionUid,
        })
      ).uid;
    const intern = async () => {
      const result: any = await s.runtime.invoke(
        bobsThing,
        "fx_intern",
        { label: "FX shared name" },
        [...bob.visibleCollections],
        bobs,
        bobs,
      );
      return result.raw.returnMap.thing as Uid;
    };

    const hers = await named(alices);
    const first = await intern();
    expect(first).not.toBe(hers);
    expect(await intern()).toBe(first);
    expect(await bobsFactsNaming(hers)).toBe(0);
  });

  it("accepts a private fact about a public thing on every route", async () => {
    const synonym = (name: string): Row => ({
      lh_object_uid: publicThing,
      lh_object_name: name,
      rel_type_uid: SYNONYM,
      rel_type_name: "is a synonym of",
      rh_object_uid: publicThing,
      rh_object_name: "fx public thing",
    });
    const answers: Record<string, string> = {};
    for (const [route, write] of Object.entries(creates)) {
      answers[route] = await answerOf(write(synonym(`fx ${route}`)));
    }
    for (const [route, write] of Object.entries(updates)) {
      answers[route] = await answerOf(
        write(await stored(), synonym(`fx ${route}`)),
      );
    }
    expect(answers).toEqual(everyRoute(Object.keys(answers), "accepted"));
  });

  it("accepts anything, a date and a number on every route", async () => {
    const underAnything = async (): Promise<Row> => ({
      lh_object_uid: (
        await mintKind(s.factService, {
          name: "fx Bob's kind",
          parentUid: PHYSICAL_OBJECT,
          collectionUid: bobs,
        })
      ).uid,
      lh_object_name: "fx Bob's kind",
      rel_type_uid: SPECIALIZES,
      rel_type_name: "is a specialization of",
      rh_object_uid: ANYTHING,
      rh_object_name: "anything",
    });
    const aDay = async (): Promise<Row> => {
      day += 1;
      const dd = String(day).padStart(2, "0");
      return {
        lh_object_uid: `290102${dd}`,
        lh_object_name: `02/${dd}/2901`,
        rel_type_uid: CLASSIFIED,
        rel_type_name: "is classified as a",
        rh_object_uid: DATE,
        rh_object_name: "date",
      };
    };
    const aNumber = async (): Promise<Row> => {
      day += 1;
      return {
        lh_object_uid: `#9173${100 + day}E-2`,
        lh_object_name: `9173${100 + day}`.replace(/(\d\d)$/, ".$1"),
        rel_type_uid: VALUE_OF,
        rel_type_name: "is a qualification of",
        rh_object_uid: TWO_DECIMALS,
        rh_object_name: "rational number with two decimals",
      };
    };
    for (const make of [underAnything, aDay, aNumber]) {
      const answers: Record<string, string> = {};
      for (const [route, write] of Object.entries(creates)) {
        answers[route] = await answerOf(write(await make()));
      }
      for (const [route, write] of Object.entries(updates)) {
        answers[route] = await answerOf(write(await stored(), await make()));
      }
      expect(answers).toEqual(everyRoute(Object.keys(answers), "accepted"));
    }

    const { lh_object_name, ...unnamed } = await aDay();
    const related: any = await creates["fact:relateByTriple"](unnamed);
    expect(related.fact.lh_object_name).toBe(lh_object_name);
  });

  it("accepts new things made in the same write", async () => {
    const batch = [
      {
        lh_object_uid: tempUid(1),
        lh_object_name: "fx new kind",
        rel_type_uid: SPECIALIZES,
        rel_type_name: "is a specialization of",
        rh_object_uid: kind,
        rh_object_name: "fx kind",
        collection_uid: bobs,
      },
      {
        lh_object_uid: tempUid(2),
        lh_object_name: "fx new thing",
        rel_type_uid: CLASSIFIED,
        rel_type_name: "is classified as a",
        rh_object_uid: tempUid(1),
        rh_object_name: "fx new kind",
        collection_uid: bobs,
      },
    ];
    expect({
      batch: await answerOf(
        facts.handleFactSubmitBatch({ facts: batch, callerScope: bob }, client),
      ),
      persist: await answerOf(
        pull.handlePushPersist(
          {
            drafts: batch.map((fact, i) => ({
              fact_uid: tempUid(11 + i),
              ...fact,
            })),
            callerScope: bob,
          },
          client,
        ),
      ),
      method: await answerOf(
        s.runtime.invoke(
          bobsThing,
          "fx_intern",
          { label: "fx made by a method" },
          [...bob.visibleCollections],
          bobs,
          bobs,
        ),
      ),
    }).toEqual({ batch: "accepted", persist: "accepted", method: "accepted" });
  });

  it("leaves an update alone that names nothing new", async () => {
    const answers: Record<string, string[]> = {};
    for (const [route, write] of Object.entries(updates)) {
      const mine = await thing(bobs);
      const uid = await stored({
        lh_object_uid: mine,
        rel_type_uid: LINK,
        rel_type_name: "",
        rh_object_uid: hiddenThing,
      });
      answers[route] = [
        await answerOf(write(uid, { partial_definition: "fx reworded" })),
        await answerOf(
          write(uid, { lh_object_uid: hiddenThing, rh_object_uid: mine }),
        ),
      ];
    }
    expect(answers).toEqual(
      Object.fromEntries(
        Object.keys(updates).map((route) => [route, ["accepted", "accepted"]]),
      ),
    );
  });

  it("accepts the person signup writes", async () => {
    const answer = await answerOf(
      facts.handleFactCreate(
        {
          lh_object_uid: tempUid(1),
          lh_object_name: "fx newcomer",
          rel_type_uid: CLASSIFIED,
          rel_type_name: "is classified as a",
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

  const setupWrites = async (
    visible: (collection: Uid | null) => Promise<Uid[]>,
  ) =>
    s.graphService.runRolledBack(async () => {
      await s.graphService.execWriteQuery(
        "UPDATE facts SET rel_type_uid = '4730' WHERE rel_type_uid = '1227'",
        [],
      );
      expect(await s.entityRetrieval.getPublicCollectionUids()).toEqual([]);
      const [group] = await s.graphService.execQuery<{ uid: Uid }>(
        "SELECT lh_object_uid AS uid FROM facts WHERE lh_object_name = 'public fact collections' AND rel_type_uid = '1225'",
        [],
      );
      const [elsewhere] = await s.graphService.execQuery<{ uid: Uid }>(
        `SELECT f.collection_uid AS uid FROM facts f
          WHERE EXISTS (SELECT 1 FROM facts d WHERE d.lh_object_uid = f.collection_uid
                          AND d.rel_type_uid = '1225' AND d.collection_uid <> d.lh_object_uid)
          ORDER BY uid LIMIT 1`,
        [],
      );
      const write = async (
        lh: Uid,
        name: string,
        rel: [Uid, string],
        rh: Uid,
        rhName: string,
        named: Uid | null = null,
      ) =>
        answerOf(
          facts.handleFactCreate(
            {
              lh_object_uid: lh,
              lh_object_name: name,
              rel_type_uid: rel[0],
              rel_type_name: rel[1],
              rh_object_uid: rh,
              rh_object_name: rhName,
              collection_uid: null,
              callerScope: {
                visibleCollections: await visible(named),
                writableCollections: [],
                isAdmin: true,
              },
            } as any,
            client,
          ),
        );
      return {
        elsewhere: elsewhere.uid,
        answers: [
          await write(
            tempUid(1),
            "fx personal collection",
            [SPECIALIZES, "is a specialization of"],
            COLLECTION_OF_IDEAS,
            "collection of ideas",
          ),
          await write(
            tempUid(1),
            "fx public collections",
            [CLASSIFIED, "is classified as a"],
            PLURAL_THING,
            "plural individual thing",
          ),
          await write(
            elsewhere.uid,
            "fx loaded collection",
            [MEMBER, "is an element of"],
            group.uid,
            "public fact collections",
            elsewhere.uid,
          ),
        ],
      };
    });

  it("accepts what setup writes while no collection is public", async () => {
    const loaded = (
      await pool.query(
        "SELECT DISTINCT collection_uid AS uid FROM facts WHERE collection_uid IS NOT NULL",
      )
    ).rows.map((row) => row.uid as Uid);
    const { answers } = await setupWrites(async () => loaded);
    expect(answers).toEqual(["accepted", "accepted", "accepted"]);
  });

  it("refuses setup's writes from a caller who lists no collection while none is public", async () => {
    const { answers, elsewhere } = await setupWrites(async (named) =>
      named ? [named] : [],
    );
    expect(answers[0]).toMatch(/^(1146|970178) is unavailable$/);
    expect(answers[1]).toMatch(/^(1225|1330) is unavailable$/);
    expect(answers[2]).toMatch(
      new RegExp(`^(${elsewhere}|${MEMBER}) is unavailable$`),
    );
  });
});
