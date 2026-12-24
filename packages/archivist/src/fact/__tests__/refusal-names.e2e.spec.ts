import Redis from "ioredis";
import { Pool } from "pg";
import { Uid } from "@relica/types";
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
import { FactHandlers } from "../../websocket/handlers/fact.handlers";

const PHYSICAL_OBJECT = "730044";
const RELATION = "2850";
const CLASSIFIED = "1225";
const PART_OF = "1190";
const SYNONYM = "1981";
const NOBODY = "1999999999";
const HERS = /fx alice/i;

type Row = Record<string, unknown>;
type Place = "left" | "relation" | "right" | "validity context";
const PLACES: Place[] = ["left", "relation", "right", "validity context"];

describe("a refusal names only what the caller can see, E2E (#183)", () => {
  let pool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let facts: FactHandlers;
  let bobs: Uid;
  let bob: DeleteScope;
  let kind: Uid;
  let bobsThing: Uid;
  let hidden: Record<Place, Uid>;
  let seen: Record<Place, Uid>;
  let labelled: Uid;

  const client = null as any;

  const aKind = async () =>
    (
      await mintKind(s.factService, {
        name: "fx other kind",
        parentUid: PHYSICAL_OBJECT,
      })
    ).uid;

  const aWhole = async () =>
    (
      await mintIndividual(s.factService, {
        name: "fx whole",
        kindUid: kind,
        collectionUid: bobs,
      })
    ).uid;

  const base = async (): Promise<Row> => ({
    lh_object_uid: bobsThing,
    lh_object_name: "fx Bob's thing",
    rel_type_uid: CLASSIFIED,
    rel_type_name: "is classified as a",
    rh_object_uid: await aKind(),
    rh_object_name: "fx other kind",
    collection_uid: bobs,
  });

  const naming = async (place: Place, uid: Uid, name: string): Promise<Row> => {
    const [uidColumn, nameColumn] = {
      left: ["lh_object_uid", "lh_object_name"],
      relation: ["rel_type_uid", "rel_type_name"],
      right: ["rh_object_uid", "rh_object_name"],
      "validity context": ["valid_ctx_uid", "valid_ctx_name"],
    }[place];
    const partOfAWhole = {
      rel_type_uid: PART_OF,
      rel_type_name: "",
      rh_object_uid: await aWhole(),
      rh_object_name: "fx whole",
    };
    return {
      ...(await base()),
      ...(place === "left" && partOfAWhole),
      [uidColumn]: uid,
      [nameColumn]: name,
    };
  };

  const settled = async (work: Promise<unknown>) => {
    try {
      return { answer: await work };
    } catch (error) {
      return { refused: (error as Error).message };
    }
  };

  const checks: Record<string, (fact: Row) => Promise<unknown>> = {
    "fact:submitBatch": (fact) =>
      settled(
        facts.handleFactSubmitBatch(
          { facts: [fact], callerScope: bob },
          client,
        ),
      ),
    "fact:submitFact": (fact) =>
      settled(
        facts.handleFactSubmitFact(
          { ...fact, callerScope: bob } as any,
          client,
        ),
      ),
    "fact:validateBatch": (fact) =>
      settled(
        facts.handleFactValidateBatch(
          { facts: [fact], visibleCollections: bob.visibleCollections },
          client,
        ),
      ),
    "fact:validate": (fact) =>
      settled(
        facts.handleFactValidate(
          { ...fact, visibleCollections: bob.visibleCollections } as any,
          client,
        ),
      ),
  };

  const dryRunsOf = (
    method: string,
    params: Record<string, unknown>,
  ): Record<string, (uid: Uid) => Promise<unknown>> => ({
    "dry run": (otherUid) =>
      settled(
        s.runtime.dryRunInvoke(
          bobsThing,
          method,
          { ...params, otherUid },
          [...bob.visibleCollections],
          bobs,
          bobs,
        ),
      ),
    "script dry run": (otherUid) =>
      settled(
        s.runtime.dryRunScript(
          [{ target: bobsThing, method, args: { ...params, otherUid } }] as any,
          [...bob.visibleCollections],
          bobs,
          bobs,
        ),
      ),
  });
  const dryRuns = dryRunsOf("fx_misname", { name: "x" });
  const namingRuns = dryRunsOf("fx_name", {});

  const blind = (answer: unknown, uid: Uid) =>
    JSON.stringify(answer)
      .split(uid)
      .join("<uid>")
      .replace(/\b1\d{9}\b/g, "<other>");

  const refuses = (answer: unknown) =>
    /accepted names|unavailable/.test(JSON.stringify(answer));

  const showsNothingOfHers = async (check: string) => {
    for (const place of PLACES) {
      for (const uid of [hidden[place], seen[place]]) {
        for (const name of place === "validity context" ? ["x"] : ["x", ""]) {
          const answer = await checks[check](await naming(place, uid, name));
          const text = JSON.stringify(answer);
          expect({ place, uid, name, text }).toEqual({
            place,
            uid,
            name,
            text: expect.not.stringMatching(HERS),
          });
          if (name)
            expect({ place, text, refused: refuses(answer) }).toEqual({
              place,
              text,
              refused: true,
            });
        }
      }
    }
    const filledIn = await checks[check]({
      ...(await naming("left", labelled, "")),
      rh_object_name: "x",
    });
    expect(JSON.stringify(filledIn)).not.toMatch(HERS);
  };

  beforeAll(async () => {
    pool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    facts = new FactHandlers(s.factService, s.gellishBaseService);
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
    const alices = await collection("fx her facts");
    bobs = await collection("fx his facts");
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
    const thing = async (name: string, kindUid: Uid, collectionUid?: Uid) =>
      (
        await mintIndividual(s.factService, {
          name,
          kindUid,
          collectionUid,
        })
      ).uid;
    kind = await kindNamed("fx kind", PHYSICAL_OBJECT);
    bobsThing = await thing("fx Bob's thing", kind, bobs);

    const things = async (whose: string, collectionUid?: Uid) => ({
      left: await thing(`fx ${whose} thing`, kind, collectionUid),
      relation: await kindNamed(
        `fx ${whose} relation`,
        RELATION,
        collectionUid,
      ),
      right: await kindNamed(
        `fx ${whose} kind`,
        PHYSICAL_OBJECT,
        collectionUid,
      ),
      "validity context": await thing(
        `fx ${whose} context`,
        kind,
        collectionUid,
      ),
    });
    hidden = await things("Alice", alices);
    seen = await things("public");
    for (const uid of Object.values(seen)) {
      await insertFacts(s.factService, [
        {
          lh_object_uid: uid,
          lh_object_name: "fx Alice's private name",
          rel_type_uid: SYNONYM,
          rh_object_uid: uid,
          collection_uid: alices,
        },
      ]);
    }
    labelled = await thing("fx Alice's label", kind, alices);
    await insertFacts(s.factService, [
      {
        lh_object_uid: labelled,
        lh_object_name: "fx public label",
        rel_type_uid: CLASSIFIED,
        rh_object_uid: PHYSICAL_OBJECT,
      },
    ]);

    await defineFixtureMethod(s.author, {
      name: "fx_misname",
      kindUid: kind,
      params: [
        { name: "otherUid", type: "uid", required: true },
        { name: "name", type: "string", required: true },
      ],
      dsl: [
        "let $other = $otherUid.$otherName",
        "let $self = $entityUid.$entityName",
        "$other > 1190 > $self [lhName=$name]",
        "return $other",
      ].join("\n"),
    });
    await defineFixtureMethod(s.author, {
      name: "fx_name",
      kindUid: kind,
      params: [{ name: "otherUid", type: "uid", required: true }],
      dsl: [
        "let $other = $otherUid.$otherName",
        "let $self = $entityUid.$entityName",
        "$other > 1190 > $self",
        "return $other",
      ].join("\n"),
    });
  }, 60000);

  afterAll(async () => {
    await s?.graphService?.onModuleDestroy();
    await pool?.end();
    redis?.disconnect();
  });

  it("fact:submitBatch names nothing the caller can't see, on the left, relation, right and validity context", () =>
    showsNothingOfHers("fact:submitBatch"));

  it("fact:submitFact names nothing the caller can't see", () =>
    showsNothingOfHers("fact:submitFact"));

  it("fact:validateBatch names nothing the caller can't see", () =>
    showsNothingOfHers("fact:validateBatch"));

  it("fact:validate names nothing the caller can't see", () =>
    showsNothingOfHers("fact:validate"));

  it("both method dry runs name nothing the caller can't see", async () => {
    for (const run of Object.values(dryRuns)) {
      const answer = await run(hidden.left);
      expect(JSON.stringify(answer)).not.toMatch(HERS);
      expect(refuses(answer)).toBe(true);
    }
    for (const run of Object.values(namingRuns)) {
      const answer = await run(labelled);
      expect(JSON.stringify(answer)).not.toMatch(HERS);
      expect(answer).toMatchObject({
        answer: {
          wouldCreate: [
            { lh_object_uid: labelled, lh_object_name: "fx public label" },
          ],
        },
      });
    }
  });

  it("shows none of another user's private names for a thing the caller can see, in every check", async () => {
    const answers = {
      ...Object.fromEntries(
        await Promise.all(
          Object.entries(checks).map(async ([name, check]) => [
            name,
            await check(
              await naming("left", seen.left, "fx Alice's private name"),
            ),
          ]),
        ),
      ),
      ...Object.fromEntries(
        await Promise.all(
          Object.entries(dryRuns).map(async ([name, run]) => [
            name,
            await run(seen.left),
          ]),
        ),
      ),
    };
    for (const [name, answer] of Object.entries(answers)) {
      const accepted = /accepted names: \[([^\]]*)\]/.exec(
        JSON.stringify(answer),
      );
      const names = new Set(accepted?.[1].split(", "));
      expect({ name, names: [...names] }).toEqual({
        name,
        names: ['\\"fx public thing\\"'],
      });
    }
  });

  it("answers a hidden and a nonexistent UID alike on the left, relation, right and validity context, in every check", async () => {
    for (const [check, ask] of Object.entries(checks)) {
      for (const place of PLACES) {
        for (const name of ["x", ""]) {
          const [one, other] = [
            await ask(await naming(place, hidden[place], name)),
            await ask(await naming(place, NOBODY, name)),
          ];
          expect({
            check,
            place,
            name,
            answer: blind(one, hidden[place]),
          }).toEqual({
            check,
            place,
            name,
            answer: blind(other, NOBODY),
          });
        }
      }
    }
    for (const run of Object.values(dryRuns)) {
      expect(blind(await run(hidden.left), hidden.left)).toBe(
        blind(await run(NOBODY), NOBODY),
      );
    }
  });

  it("still lists the accepted names of a thing the caller can see", async () => {
    await insertFacts(s.factService, [
      {
        lh_object_uid: seen.left,
        lh_object_name: "fx Bob's own name for it",
        rel_type_uid: SYNONYM,
        rh_object_uid: seen.left,
        collection_uid: bobs,
      },
    ]);
    for (const ask of Object.values(checks)) {
      const text = JSON.stringify(
        await ask(await naming("left", seen.left, "x")),
      );
      expect(text).toContain("accepted names");
      expect(text).toContain("fx public thing");
      expect(text).toContain("fx Bob's own name for it");
    }
    const batch: any = await checks["fact:validateBatch"](
      await naming("right", seen.right, "x"),
    );
    expect(batch.answer.validationErrors[0]).toMatchObject({
      field: "rh",
      expected: "fx public kind",
      actual: "x",
    });
  });
});
