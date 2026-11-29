import Redis from "ioredis";
import { Pool } from "pg";
import {
  defineFixtureMethod,
  e2ePool,
  e2eRedis,
  mintFixtureKind,
  mintIndividual,
} from "../../../test/e2e/harness";
import {
  buildMethodServices,
  MethodServices,
} from "../../../test/e2e/method-services";

/**
 * Platform: the DSL pieces #1269's import methods stand on, through fixture
 * methods: `assert: factMayBeWritten` (relateTo), `assert: nameMayBeGiven` with
 * `[language=]` (addAlias) and the `dateOf()` binding (setDate). Whether the
 * real methods do the right thing is a content check
 * (`content-checks/document-import-methods.content.spec.ts`).
 */
describe("document-import DSL — platform E2E (#1269)", () => {
  let pgPool: Pool;
  let redis: Redis;
  let s: MethodServices;
  let collectionUid: number;
  let otherCollectionUid: number;

  const PHYSICAL_OBJECT_UID = 730044;
  const RELATION_ROOT_UID = 2850;
  const COMPOSITION_OF_AN_OCCURRENCE = 1254;

  let host: number;
  let knows: number;
  let trinity: number;
  let neo: number;
  let hidden: number;
  let french: number;

  const invoke = (
    target: number,
    method: string,
    params: Record<string, unknown>,
  ) =>
    s.runtime.invoke(
      target,
      method,
      params,
      [collectionUid],
      collectionUid,
      collectionUid,
    );

  const factsBetween = async (
    rel: number,
    a: number,
    b: number,
  ): Promise<number> =>
    Number(
      (
        await pgPool.query(
          `SELECT count(*) FROM facts WHERE rel_type_uid = $1
             AND ((lh_object_uid = $2 AND rh_object_uid = $3) OR (lh_object_uid = $3 AND rh_object_uid = $2))`,
          [rel, a, b],
        )
      ).rows[0].count,
    );

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    s = await buildMethodServices(redis);
    const collections = (
      await pgPool.query(
        `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 ORDER BY 1 LIMIT 2`,
      )
    ).rows.map((r) => Number(r.collection_uid));
    [collectionUid, otherCollectionUid] = collections;
    french = Number(
      (
        await pgPool.query(
          `SELECT lh_object_uid FROM facts
            WHERE rel_type_uid = 1726 AND rh_object_uid = 910035 AND lh_object_name = 'French'
            LIMIT 1`,
        )
      ).rows[0].lh_object_uid,
    );

    host = await mintFixtureKind(s.factService, {
      name: "fx_Host",
      parentUid: PHYSICAL_OBJECT_UID,
      collectionUid,
    });
    const person = await mintFixtureKind(s.factService, {
      name: "fx_Person",
      parentUid: PHYSICAL_OBJECT_UID,
      collectionUid,
    });
    // A relation with no roles of its own: it inherits relator/related, which
    // anything may play, so Submit's check accepts it between two people.
    knows = await mintFixtureKind(s.factService, {
      name: "fx_knowing",
      parentUid: RELATION_ROOT_UID,
      collectionUid,
    });
    const mint = (name: string, collection: number) =>
      mintIndividual(s.factService, {
        name,
        kindUid: person,
        collectionUid: collection,
      }).then((m) => m.uid);
    trinity = await mint("fx_Trinity", collectionUid);
    neo = await mint("fx_Neo", collectionUid);
    hidden = await mint("fx_Someone", otherCollectionUid);

    await defineFixtureMethod(s.author, {
      name: "fx_relate",
      kindUid: person,
      params: [
        { name: "relationUid", type: "uid", required: true },
        { name: "targetUid", type: "uid", required: true },
      ],
      returns: [{ key: "self" }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $target = $targetUid.$targetName",
        "assert: factMayBeWritten($self, $relationUid, $target)",
        "$self > $relationUid > $target",
        "return $self",
      ].join("\n"),
    });

    await defineFixtureMethod(s.author, {
      name: "fx_alias",
      kindUid: person,
      params: [
        { name: "phrase", type: "string", required: true },
        { name: "relationUid", type: "uid", required: true },
        { name: "languageUid", type: "uid", required: false },
      ],
      returns: [{ key: "self" }],
      dsl: [
        "let $self = $entityUid.$entityName",
        "let $lang = $languageUid.$languageName?",
        "assert: nameMayBeGiven($self, $relationUid)",
        "$self > $relationUid > $self [lhName=$phrase, language=$lang]",
        "return $self",
      ].join("\n"),
    });

    await defineFixtureMethod(s.author, {
      name: "fx_date",
      kindUid: host,
      isStatic: true,
      params: [
        { name: "year", type: "number", required: true },
        { name: "month", type: "number", required: true },
        { name: "day", type: "number", required: true },
      ],
      returns: [{ key: "date" }],
      dsl: [
        "let $date = dateOf($year, $month, $day)",
        "let $dateKind = 550571",
        "$date > 1225 > $dateKind",
        "return $date",
      ].join("\n"),
    });
  }, 60000);

  // No data cleanup: the clone is dropped after the file.
  afterAll(async () => {
    await s?.graphService.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  describe("factMayBeWritten", () => {
    it("writes a fact Submit accepts, refuses it again, and writes the other way round", async () => {
      await invoke(trinity, "fx_relate", {
        relationUid: knows,
        targetUid: neo,
      });
      expect(await factsBetween(knows, trinity, neo)).toBe(1);

      await expect(
        invoke(trinity, "fx_relate", { relationUid: knows, targetUid: neo }),
      ).rejects.toThrow(/fx_Trinity .* fx_Neo already exists \(fact \d+\)/);
      expect(await factsBetween(knows, trinity, neo)).toBe(1);

      // A duplicate is the same relation relating the same two things in the
      // same roles (#810), so "Neo knows Trinity" is another fact.
      await invoke(neo, "fx_relate", {
        relationUid: knows,
        targetUid: trinity,
      });
      expect(await factsBetween(knows, trinity, neo)).toBe(2);
    }, 30000);

    it("refuses with Submit's role reasons, writing nothing", async () => {
      await expect(
        invoke(trinity, "fx_relate", {
          relationUid: COMPOSITION_OF_AN_OCCURRENCE,
          targetUid: neo,
        }),
      ).rejects.toThrow(/fx_Trinity.*can't play role/);
      expect(
        await factsBetween(COMPOSITION_OF_AN_OCCURRENCE, trinity, neo),
      ).toBe(0);
    }, 30000);

    it("refuses the taxonomy relations, pointing at their method", async () => {
      await expect(
        invoke(trinity, "fx_relate", { relationUid: 1146, targetUid: neo }),
      ).rejects.toThrow("makes a kind: use createKind");
    }, 20000);

    it("refuses opaquely when the target isn't visible", async () => {
      await expect(
        invoke(trinity, "fx_relate", { relationUid: knows, targetUid: hidden }),
      ).rejects.toThrow(
        `relateTo: your privileges do not permit relating ${trinity} to ${hidden}`,
      );
      expect(await factsBetween(knows, trinity, hidden)).toBe(0);
    }, 20000);
  });

  describe("nameMayBeGiven and [language=]", () => {
    it("writes a code in a language", async () => {
      await invoke(trinity, "fx_alias", {
        phrase: "fx_T",
        relationUid: 1983,
        languageUid: french,
      });
      const row = (
        await pgPool.query(
          `SELECT lh_object_name, rh_object_uid, language_uid, language FROM facts
            WHERE rel_type_uid = 1983 AND lh_object_uid = $1`,
          [trinity],
        )
      ).rows[0];
      expect(row).toMatchObject({
        lh_object_name: "fx_T",
        rh_object_uid: String(trinity),
        language_uid: String(french),
        language: "French",
      });
    }, 20000);

    it("refuses an inverse on a person and a language that isn't one", async () => {
      await expect(
        invoke(trinity, "fx_alias", { phrase: "fx_x", relationUid: 1986 }),
      ).rejects.toThrow(
        /An inverse is a name for a kind of relation, and .* isn't one/,
      );
      await expect(
        invoke(trinity, "fx_alias", {
          phrase: "fx_y",
          relationUid: 1981,
          languageUid: neo,
        }),
      ).rejects.toThrow(/isn't a language/);
    }, 20000);
  });

  describe("dateOf", () => {
    it("classifies the date under its own UID and name", async () => {
      await invoke(host, "fx_date", { year: 1996, month: 2, day: 19 });
      const row = (
        await pgPool.query(
          `SELECT lh_object_name FROM facts
            WHERE lh_object_uid = 19960219 AND rel_type_uid = 1225 AND rh_object_uid = 550571
              AND collection_uid = $1`,
          [collectionUid],
        )
      ).rows[0];
      expect(row?.lh_object_name).toBe("02/19/1996");
    }, 20000);

    it("refuses a date that doesn't exist, in a dry run too", async () => {
      await expect(
        invoke(host, "fx_date", { year: 1996, month: 2, day: 30 }),
      ).rejects.toThrow("dateOf: February 30, 1996 isn't a date");
      await expect(
        s.runtime.dryRunInvoke(
          host,
          "fx_date",
          { year: 2023, month: 2, day: 29 },
          [collectionUid],
          collectionUid,
          collectionUid,
        ),
      ).rejects.toThrow("February 29, 2023 isn't a date");
    }, 20000);
  });
});
