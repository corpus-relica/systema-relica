import Redis from "ioredis";
import { Pool } from "pg";
import { isTempUid, Uid } from "@relica/types";
import {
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
import { PullHandlers } from "../../websocket/handlers/pull.handlers";
import { PullService } from "../pull.service";
import { PushFactDraft, PushResult, PushService } from "../push.service";
import { PullEntity } from "../pull.types";

const PHYSICAL_OBJECT = "730044";
const COLLECTION_OF_FACTS = "970178";
const CLASSIFIED = "1225";
const LINK = "5754";
const LINK_NAME = "binary relation between physical objects";
const MISSING_FACT = "2999999999";
const MISSING_THING = "1999999999";
const SECRET = "fx secret";

const COPIED_COLUMNS = [
  "rel_type_uid",
  "rel_type_name",
  "rh_object_uid",
  "rh_object_name",
  "rh_role_uid",
  "rh_role_name",
  "lh_object_name",
  "uom_uid",
  "uom_name",
  "partial_definition",
  "full_definition",
  "collection_uid",
  "collection_name",
  "language_uid",
  "language",
];

const NAME_SPEC = { name: { _field: "lh_object_name" } };
const LINK_SPEC = { link: { _via: LINK } };
const LABEL_SPEC = { label: { _via: LINK, _field: "rh_object_name" } };

describe("what scaffold reads for a caller, E2E (#193)", () => {
  let pool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let handlers: PullHandlers;
  let mine: Uid;
  let theirs: Uid;
  let stranger: Uid[];
  let owner: Uid[];
  let kind: Uid;
  let root: Uid;
  let secretThing: Uid;
  let secretFact: any;

  const scaffold = (
    spec: Record<string, unknown>,
    payload: Record<string, unknown>,
    visibleCollections: Uid[],
  ): Promise<PushResult> => {
    const message = { spec, payload, visibleCollections };
    return handlers.handlePushScaffold(message, null as any);
  };

  const thing = async (name: string, collectionUid: Uid, kindUid = kind) =>
    (await mintIndividual(s.factService, { name, kindUid, collectionUid })).uid;

  const link = async (
    from: Uid,
    to: Uid,
    collectionUid: Uid,
    extra: Record<string, unknown> = {},
  ) => {
    const [row] = await insertFacts(s.factService, [
      {
        lh_object_uid: from,
        rel_type_uid: LINK,
        rh_object_uid: to,
        collection_uid: collectionUid,
        ...extra,
      },
    ]);
    return row;
  };

  const storedColumns = async (factUid: Uid) => {
    const { rows } = await pool.query(
      `SELECT ${COPIED_COLUMNS.join(", ")} FROM facts WHERE fact_uid = $1`,
      [factUid],
    );
    return rows[0];
  };

  const requests = (factUid: Uid) => ({
    root: [NAME_SPEC, { _uid: root, _factUid: factUid, name: "fx edited" }],
    "nested node": [
      LINK_SPEC,
      { _uid: root, link: { _uid: "1", _factUid: factUid } },
    ],
    "scalar field": [
      LABEL_SPEC,
      { _uid: root, label: { _factUid: factUid, value: "fx edited" } },
    ],
  });

  type Place = keyof ReturnType<typeof requests>;
  const PLACES: Place[] = ["root", "nested node", "scalar field"];

  const ask = (place: Place, factUid: Uid, scope: Uid[]) => {
    const [spec, payload] = requests(factUid)[place];
    return scaffold(spec, payload, scope);
  };

  const refusal = async (attempt: Promise<unknown>): Promise<string> =>
    attempt.then(
      () => "answered",
      (error: Error) => error.message,
    );

  beforeAll(async () => {
    pool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    handlers = new PullHandlers(
      new PullService(s.graphService, s.cacheService, s.gellishBaseService),
      new PushService(
        (s.factService as any).uidService,
        s.factService,
        s.graphService,
      ),
    );

    const collection = async (name: string) =>
      (
        await mintIndividual(s.factService, {
          name,
          kindUid: COLLECTION_OF_FACTS,
        })
      ).uid;
    mine = await collection("fx mine");
    theirs = await collection("fx theirs");
    const library = await s.entityRetrieval.getPublicCollectionUids();
    stranger = [...library, mine];
    owner = [...library, mine, theirs];

    kind = (
      await mintKind(s.factService, {
        name: "fx kind",
        parentUid: PHYSICAL_OBJECT,
        collectionUid: mine,
      })
    ).uid;
    root = await thing("fx root", mine);
    secretThing = await thing(`${SECRET} thing`, theirs);
    secretFact = await link(
      await thing(`${SECRET} source`, theirs),
      secretThing,
      theirs,
      {
        partial_definition: `${SECRET} partial`,
        full_definition: `${SECRET} full`,
      },
    );
  });

  afterAll(async () => {
    await pool?.end();
    redis?.disconnect();
  });

  describe("hidden fact UID", () => {
    it.each(PLACES)("reads nothing of the fact for the %s", async (place) => {
      const seen = await ask(place, secretFact.fact_uid, owner);
      expect(JSON.stringify(seen.facts)).toContain(`${SECRET} partial`);

      const { facts } = await ask(place, secretFact.fact_uid, stranger);

      expect(facts).toHaveLength(1);
      expect(facts[0].fact_uid).toBe(secretFact.fact_uid);
      const answered = JSON.stringify(facts);
      expect(answered).not.toContain(SECRET);
      expect(answered).not.toContain(secretThing);
      expect(answered).not.toContain(theirs);
    });
  });

  describe("same answer as a missing one", () => {
    it.each(PLACES)("for a fact UID on the %s", async (place) => {
      const { rows } = await pool.query(
        "SELECT 1 FROM facts WHERE fact_uid = $1",
        [MISSING_FACT],
      );
      expect(rows).toEqual([]);

      const hidden = await ask(place, secretFact.fact_uid, stranger);
      const missing = await ask(place, MISSING_FACT, stranger);

      const withoutUid = (answer: PushResult, uid: Uid) =>
        JSON.parse(JSON.stringify(answer).split(uid).join("the UID"));
      expect(withoutUid(hidden, secretFact.fact_uid)).toEqual(
        withoutUid(missing, MISSING_FACT),
      );
    });

    it("for a root that exists only in another collection", async () => {
      const edit = (uid: Uid, scope: Uid[]) =>
        scaffold(NAME_SPEC, { _uid: uid, name: "fx edited" }, scope);
      expect((await edit(secretThing, owner)).facts).toHaveLength(1);

      const hidden = await refusal(edit(secretThing, stranger));
      const missing = await refusal(edit(MISSING_THING, stranger));

      expect(missing).toContain("no classification fact found");
      expect(hidden.split(secretThing).join("the UID")).toBe(
        missing.split(MISSING_THING).join("the UID"),
      );
    });
  });

  describe("lookups in scope", () => {
    it("leaves a hidden thing's name out", async () => {
      const named = async (scope: Uid[]) =>
        (
          await scaffold(
            LINK_SPEC,
            { _uid: root, link: { _uid: secretThing } },
            scope,
          )
        ).facts[0].rh_object_name;

      expect(await named(owner)).toBe(`${SECRET} thing`);
      expect(await named(stranger)).toBeUndefined();
    });

    it("leaves a hidden kind's name out of a new thing's classification", async () => {
      const secretKind = (
        await mintKind(s.factService, {
          name: `${SECRET} kind`,
          parentUid: PHYSICAL_OBJECT,
          collectionUid: theirs,
        })
      ).uid;
      const spec = { _type: [CLASSIFIED, secretKind], ...LINK_SPEC };
      const payload = {
        _uid: "1",
        link: { _uid: "2", _factUid: "3" },
      };
      const classification = async (scope: Uid[]) =>
        (await scaffold(spec, payload, scope)).facts.find(
          (fact) => fact.rh_object_uid === secretKind,
        );

      expect((await classification(owner)).rh_object_name).toBe(
        `${SECRET} kind`,
      );
      expect((await classification(stranger)).rh_object_name).toBeUndefined();
    });

    it("doesn't use a classification stored in a hidden collection", async () => {
      const uid = await thing("fx classified elsewhere", theirs);
      await link(uid, root, mine);
      const edit = (scope: Uid[]) =>
        scaffold(NAME_SPEC, { _uid: uid, name: "fx edited" }, scope);

      expect((await edit(owner)).facts[0].rh_object_uid).toBe(kind);
      expect(await refusal(edit(stranger))).toContain(
        "no classification fact found",
      );
    });

    it("doesn't find a hidden fact by its triple", async () => {
      const from = await thing("fx from", mine);
      const to = await thing("fx to", mine);
      const stored = await link(from, to, theirs);
      const found = async (scope: Uid[]) =>
        (await scaffold(LINK_SPEC, { _uid: from, link: { _uid: to } }, scope))
          .facts[0].fact_uid;

      expect(await found(owner)).toBe(stored.fact_uid);
      expect(isTempUid(await found(stranger))).toBe(true);
    });

    it("doesn't find a hidden fact by its relation or by its value", async () => {
      const from = await thing("fx labelled", mine);
      const to = await thing("fx label", mine);
      const stored = await link(from, to, theirs);
      const one = async (scope: Uid[]) =>
        (await scaffold(LABEL_SPEC, { _uid: from, label: "fx label" }, scope))
          .facts[0];
      const several = async (scope: Uid[]) =>
        (
          await scaffold(
            { label: { ...LABEL_SPEC.label, _array: true } },
            { _uid: from, label: ["fx label"] },
            scope,
          )
        ).facts[0];

      for (const read of [one, several]) {
        expect(await read(owner)).toMatchObject({
          fact_uid: stored.fact_uid,
          rh_object_uid: to,
        });
        const draft = await read(stranger);
        expect(isTempUid(draft.fact_uid)).toBe(true);
        expect(isTempUid(draft.rh_object_uid)).toBe(true);
      }
    });

    it("doesn't reuse a hidden thing with the same kind and name", async () => {
      const from = await thing("fx holder", mine);
      const stored = await link(from, await thing("fx old", mine), mine);
      const twin = await thing(`${SECRET} twin`, theirs);
      const spec = {
        label: { ...LABEL_SPEC.label, _type: [CLASSIFIED, kind] },
      };
      const changed = async (scope: Uid[]) =>
        (
          await scaffold(spec, { _uid: from, label: `${SECRET} twin` }, scope)
        ).facts.find((fact) => fact.fact_uid === stored.fact_uid);

      expect((await changed(owner)).rh_object_uid).toBe(twin);
      expect(isTempUid((await changed(stranger)).rh_object_uid)).toBe(true);
    });
  });

  describe("what stays readable", () => {
    it("reads global facts, and only those, for an empty scope", async () => {
      const from = await thing("fx open from", mine);
      const to = await thing("fx open to", mine);
      const [open] = await insertFacts(s.factService, [
        {
          lh_object_uid: from,
          rel_type_uid: LINK,
          rh_object_uid: to,
          partial_definition: "fx open text",
        },
      ]);
      expect((await storedColumns(open.fact_uid)).collection_uid).toBeNull();
      const other = await link(to, from, mine, {
        partial_definition: "fx closed text",
      });

      const answered = async (factUid: Uid) =>
        (await ask("nested node", factUid, [])).facts[0].partial_definition;

      expect(await answered(open.fact_uid)).toBe("fx open text");
      expect(await answered(other.fact_uid)).toBeUndefined();
    });

    it("finds the caller's fact when a hidden one matches as well", async () => {
      const from = await thing("fx two labels", mine);
      await link(from, await thing("fx their label", theirs), theirs);
      const own = await link(from, await thing("fx my label", mine), mine);

      const { facts } = await scaffold(
        LABEL_SPEC,
        { _uid: from, label: "fx edited" },
        stranger,
      );

      expect(facts[0].fact_uid).toBe(own.fact_uid);
    });
  });

  describe("owner round trip", () => {
    const spec = {
      ...NAME_SPEC,
      link: {
        _via: LINK,
        name: { _field: "rh_object_name" },
        ...LABEL_SPEC,
      },
    };
    let start: Uid;
    let middle: Uid;
    let classification: Uid;
    let first: any;
    let second: any;

    const pulled = async () =>
      (
        await handlers.handlePullFetch(
          { rootUid: start, spec, visibleCollections: owner },
          null as any,
        )
      ).result as PullEntity;

    const edited = (object: PullEntity) => ({
      ...object,
      name: { ...(object.name as object), value: "fx start edited" },
      link: {
        ...(object.link as PullEntity),
        label: {
          ...((object.link as PullEntity).label as object),
          value: "fx end edited",
        },
      },
    });

    const withoutFactUids = (value: any): any =>
      Array.isArray(value)
        ? value.map(withoutFactUids)
        : value && typeof value === "object"
          ? Object.fromEntries(
              Object.entries(value)
                .filter(([key]) => key !== "_factUid")
                .map(([key, child]) => [key, withoutFactUids(child)]),
            )
          : value;

    const byUid = (facts: PushFactDraft[]) =>
      Object.fromEntries(facts.map((fact) => [fact.fact_uid, fact]));

    beforeAll(async () => {
      const minted = await mintIndividual(s.factService, {
        name: "fx start",
        kindUid: kind,
        collectionUid: mine,
      });
      start = minted.uid;
      classification = minted.factUid;
      middle = await thing("fx middle", mine);
      first = await link(start, middle, mine);
      second = await link(middle, await thing("fx end", theirs), theirs);
    });

    it("answers the stored facts with the edits, from the fact UIDs", async () => {
      const { facts } = await scaffold(spec, edited(await pulled()), owner);

      expect(byUid(facts)).toEqual({
        [classification]: {
          ...(await storedColumns(classification)),
          fact_uid: classification,
          lh_object_uid: start,
          lh_object_name: "fx start edited",
        },
        [first.fact_uid]: {
          ...(await storedColumns(first.fact_uid)),
          fact_uid: first.fact_uid,
          lh_object_uid: start,
          lh_object_name: "fx start edited",
        },
        [second.fact_uid]: {
          ...(await storedColumns(second.fact_uid)),
          fact_uid: second.fact_uid,
          lh_object_uid: middle,
          rh_object_uid: "1",
          rh_object_name: "fx end edited",
        },
      });
    });

    it("finds the same facts without their UIDs", async () => {
      const payload = withoutFactUids(edited(await pulled()));
      const { facts } = await scaffold(spec, payload, owner);

      const drafts = byUid(facts);
      const { rel_type_name: classifiedAs, ...classified } =
        drafts[classification];
      const { rows } = await pool.query(
        `SELECT lh_object_name AS name FROM facts WHERE lh_object_uid = $1
         UNION SELECT rh_object_name FROM facts WHERE rh_object_uid = $1`,
        [CLASSIFIED],
      );
      expect(rows.map((row) => row.name)).toContain(classifiedAs);
      expect({ ...drafts, [classification]: classified }).toEqual({
        [classification]: {
          fact_uid: classification,
          lh_object_uid: start,
          lh_object_name: "fx start edited",
          rel_type_uid: CLASSIFIED,
          rh_object_uid: kind,
          rh_object_name: "fx kind",
        },
        [first.fact_uid]: {
          fact_uid: first.fact_uid,
          lh_object_uid: start,
          lh_object_name: "fx start edited",
          rel_type_uid: LINK,
          rel_type_name: LINK_NAME,
          rh_object_uid: middle,
          rh_object_name: "fx middle",
        },
        [second.fact_uid]: {
          fact_uid: second.fact_uid,
          lh_object_uid: middle,
          lh_object_name: "fx middle",
          rel_type_uid: LINK,
          rel_type_name: LINK_NAME,
          rh_object_uid: "1",
          rh_object_name: "fx end edited",
        },
      });
    });
  });
});
