import { Pool } from "pg";
import Redis from "ioredis";
import { SearchService } from "../search.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #959: search:hybrid ranks things by how closely one of their names looks
 * like the term (trigram), one hit per thing, in the caller's collections.
 * Needs migration 006 (pg_trgm) in the template.
 *
 * Fixtures use invented words, so library names don't interfere:
 *   quorvanite ⊂ physical object, with synonym glimbershard, abbreviation
 *     QVX and a symbol stored the library's way (quorvanite > 5523 > qvz)
 *   quorvanite pump ⊂ quorvanite; Dabbo's quorvanite, an individual of it
 *   zentrish, a value of quorvanite, with a synonym zentrisk
 *   quorvanite period, a period individual (never matched)
 *   quorvanite secret ⊂ physical object, in a hidden collection
 *   a number kind ⊂ number with the value 77.25
 *   plombix memo ⊂ information, with the value vellistrade minutes, a piece
 *     of information stored the Gellish way (#1121, #1186)
 */
describe("search:hybrid — E2E (#959)", () => {
  const PHYSICAL_OBJECT_UID = 730044;
  const NUMBER_UID = 910132;
  const PERIOD_UID = 2064;
  const INFORMATION_UID = 970002;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let search: SearchService;
  let visible: number;
  let hidden: number;
  // A second collection the caller sees, to narrow to (#1217).
  let other: number;
  const uid: Record<string, number> = {};

  const find = (input: Parameters<SearchService["searchHybrid"]>[0]) =>
    search.searchHybrid(input, [visible]);
  const uids = async (input: Parameters<SearchService["searchHybrid"]>[0]) =>
    (await find(input)).hits.map((hit) => hit.uid);

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    search = new SearchService(
      graphService,
      services.cacheService,
      services.gellishBaseService,
    );

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 3`,
    );
    [visible, hidden, other] = collections.rows.map((row) =>
      Number(row.collection_uid),
    );

    const { factService } = services;
    const kind = async (
      key: string,
      name: string,
      parentUid: number,
      collectionUid = visible,
      relTypeUid?: number,
    ) =>
      (uid[key] = (
        await mintKind(factService, {
          name,
          parentUid,
          collectionUid,
          ...(relTypeUid
            ? { relTypeUid, relTypeName: "is a qualification of" }
            : {}),
        })
      ).uid);
    const nameFact = (
      thing: number,
      relTypeUid: number,
      relTypeName: string,
      lhName: string,
      rhName: string,
      collectionUid: number | null = visible,
    ) => ({
      lh_object_uid: thing,
      lh_object_name: lhName,
      rel_type_uid: relTypeUid,
      rel_type_name: relTypeName,
      rh_object_uid: thing,
      rh_object_name: rhName,
      collection_uid: collectionUid,
    });

    await kind("stone", "quorvanite", PHYSICAL_OBJECT_UID);
    // A second defining fact, with the definition, on a higher fact UID: a
    // legacy duplicate, which the write path refuses since #810, so it is
    // planted the way the library's were. Same parent, so no cache changes.
    await pgPool.query(
      // e2e-policy-exception: a duplicate fact (#810 refuses writing one) is the scenario under test
      `INSERT INTO facts (fact_uid, lh_object_uid, lh_object_name, rel_type_uid,
         rel_type_name, rh_object_uid, rh_object_name, partial_definition,
         full_definition, collection_uid)
       VALUES (nextval('fact_uid_seq'), $1, 'quorvanite', 1146,
         'is a specialization of', $2, 'physical object', 'that glows faintly',
         'is a physical object that glows faintly', $3)`,
      [uid.stone, PHYSICAL_OBJECT_UID, visible],
    );
    // Named on its defining fact, as real writes are: hits read parents' names
    // from there (#1208).
    uid.pump = (
      await mintKind(factService, {
        name: "quorvanite pump",
        parentUid: uid.stone,
        parentName: "quorvanite",
        collectionUid: visible,
      })
    ).uid;
    await kind("value", "zentrish", uid.stone, visible, 1726);
    await kind("secret", "quorvanite secret", PHYSICAL_OBJECT_UID, hidden);
    await kind("numbers", "plinkle count", NUMBER_UID);
    await kind("number", "77.25", uid.numbers, visible, 1726);
    await kind("memoKind", "plombix memo", INFORMATION_UID);
    await kind("memo", "vellistrade minutes", uid.memoKind, visible, 1726);
    uid.dabbo = (
      await mintIndividual(factService, {
        name: "Dabbo's quorvanite",
        kindUid: uid.stone,
        collectionUid: visible,
      })
    ).uid;
    uid.period = (
      await mintIndividual(factService, {
        name: "quorvanite period",
        kindUid: PERIOD_UID,
        collectionUid: visible,
      })
    ).uid;
    await insertFacts(factService, [
      nameFact(
        uid.stone,
        1981,
        "is a synonym of",
        "glimbershard",
        "quorvanite",
      ),
      nameFact(uid.stone, 1982, "is an abbreviation of", "QVX", "quorvanite"),
      nameFact(uid.stone, 5523, "is symbolised by", "quorvanite", "qvz"),
      nameFact(uid.value, 1981, "is a synonym of", "zentrisk", "zentrish"),
      // #1217: names in the other collection, of things defined in `visible`,
      // and a global one.
      nameFact(
        uid.stone,
        1981,
        "is a synonym of",
        "brindleshard",
        "quorvanite",
        other,
      ),
      nameFact(
        uid.value,
        1981,
        "is a synonym of",
        "zentrosk",
        "zentrish",
        other,
      ),
      nameFact(
        uid.stone,
        1981,
        "is a synonym of",
        "tolvenmarsh",
        "quorvanite",
        null,
      ),
    ]);
    await kind("lamp", "quorvanite lamp", uid.stone, other);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("finds a thing through a typo", async () => {
    expect(await uids({ query: "quorvanyte" })).toContain(uid.stone);
  });

  it("finds a typo that scores between 0.5 and 0.6 (#953)", async () => {
    // word_similarity('quorvenite', 'quorvanite') = 0.571: Postgres's default
    // 0.6 misses it.
    expect(await uids({ query: "quorvenite" })).toContain(uid.stone);
  });

  it("doesn't find a name that looks too little like the term", async () => {
    // word_similarity('quarvanyte', 'quorvanite') = 0.294
    expect(await uids({ query: "quarvanyte" })).not.toContain(uid.stone);
  });

  it("ranks the closest name first, one hit per thing", async () => {
    const found = await uids({ query: "quorvan" });
    expect(found[0]).toBe(uid.stone);
    expect(found).toEqual(expect.arrayContaining([uid.pump, uid.dabbo]));
    expect(found.filter((thing) => thing === uid.stone)).toHaveLength(1);
  });

  it.each([
    ["its synonym", "glimbershard", 1981],
    ["its abbreviation", "QVX", 1982],
    ["its symbol, stored on the right", "qvz", 5523],
  ])("finds a thing by %s, under its own name", async (_l, query, via) => {
    const [hit] = (await find({ query })).hits;
    expect(hit).toMatchObject({
      uid: uid.stone,
      name: "quorvanite",
      matchedName: query,
      matchedVia: via,
    });
  });

  it("matches a term under 3 letters by the start of a name", async () => {
    expect(await uids({ query: "qv" })).toContain(uid.stone);
    expect(await uids({ query: "vz" })).not.toContain(uid.stone);
  });

  it("says what each thing is, with its definition", async () => {
    const hits = (await find({ query: "quorvan" })).hits;
    expect(hits.find((hit) => hit.uid === uid.stone)).toMatchObject({
      nature: "kind",
      category: "physical-object",
      definition: "that glows faintly",
      sources: { trgm: expect.any(Number) },
    });
    expect(hits.find((hit) => hit.uid === uid.dabbo)).toMatchObject({
      nature: "individual",
      category: "physical-object",
      definition: "",
    });
    const [value] = (await find({ query: "zentrish", valuesOf: uid.stone }))
      .hits;
    expect(value).toMatchObject({ uid: uid.value, nature: "qualification" });
  });

  it("names each thing's parents, each once (#1208)", async () => {
    const parentsOf = async (query: string, valuesOf?: number) => {
      const { hits } = await find({ query, valuesOf });
      return Object.fromEntries(hits.map((hit) => [hit.uid, hit.parents]));
    };
    const parent = (parentUid: number, via: number) =>
      expect.objectContaining({ uid: parentUid, via });

    const found = await parentsOf("quorvan");
    // Two 1146 facts to physical object: listed once.
    expect(found[uid.stone]).toEqual([parent(PHYSICAL_OBJECT_UID, 1146)]);
    expect(found[uid.pump]).toEqual([
      { uid: uid.stone, name: "quorvanite", via: 1146 },
    ]);
    expect(found[uid.dabbo]).toEqual([parent(uid.stone, 1225)]);
    expect((await parentsOf("zentrish", uid.stone))[uid.value]).toEqual([
      parent(uid.stone, 1726),
    ]);
  });

  it("leaves values out, even through their synonyms", async () => {
    expect(await uids({ query: "zentrish" })).not.toContain(uid.value);
    expect(await uids({ query: "zentrisk" })).not.toContain(uid.value);
  });

  it("finds a piece of information, a value of an information kind (#1186)", async () => {
    expect(await uids({ query: "vellistrade minutes" })).toContain(uid.memo);
    expect(await uids({ query: "velistrade" })).toContain(uid.memo);
  });

  it("lists no piece of information in a kind picker (#1186)", async () => {
    expect(
      await uids({
        query: "vellistrade minutes",
        filter: { type: "constraint", uid: INFORMATION_UID },
      }),
    ).not.toContain(uid.memo);
    expect(
      await uids({
        query: "plombix",
        filter: { type: "constraint", uid: INFORMATION_UID },
      }),
    ).toEqual([uid.memoKind]);
  });

  it("finds one kind's values on request, typos included", async () => {
    expect(await uids({ query: "zentrsh", valuesOf: uid.stone })).toEqual([
      uid.value,
    ]);
  });

  it("matches a number kind's values by exact name only", async () => {
    expect(await uids({ query: "77.25", valuesOf: uid.numbers })).toEqual([
      uid.number,
    ]);
    expect(await uids({ query: "77.2", valuesOf: uid.numbers })).toEqual([]);
  });

  it("never matches a period individual", async () => {
    expect(await uids({ query: "quorvanite period" })).not.toContain(
      uid.period,
    );
  });

  it("doesn't see another collection", async () => {
    expect(await uids({ query: "quorvanite secret" })).not.toContain(
      uid.secret,
    );
  });

  it("restricts to a kind and its subtypes", async () => {
    expect(
      (
        await uids({
          query: "quorvan",
          filter: { type: "constraint", uid: uid.stone },
        })
      ).sort(),
    ).toEqual([uid.stone, uid.pump].sort());
  });

  it("restricts to the individuals of a kind", async () => {
    expect(
      await uids({
        query: "quorvan",
        filter: { type: "individuals-of", uid: uid.stone },
      }),
    ).toEqual([uid.dabbo]);
  });

  describe("narrowed to one collection (#1217)", () => {
    const both = () => [visible, other];
    const uidsIn = async (
      input: Parameters<SearchService["searchHybrid"]>[0],
    ) => (await search.searchHybrid(input, both())).hits.map((hit) => hit.uid);

    it("matches only names stored in that collection", async () => {
      expect(
        await uidsIn({ query: "quorvanite", collectionUID: other }),
      ).toEqual([uid.lamp]);
      expect(await uidsIn({ query: "quorvanite" })).toEqual(
        expect.arrayContaining([uid.stone, uid.pump, uid.lamp]),
      );
      expect(
        await uidsIn({ query: "quorvanite lamp", collectionUID: visible }),
      ).not.toContain(uid.lamp);
    });

    it("leaves global names out", async () => {
      const stored = await pgPool.query(
        `SELECT collection_uid FROM facts WHERE lh_object_name = 'tolvenmarsh'`,
      );
      expect(stored.rows).toEqual([{ collection_uid: null }]);
      expect(await uidsIn({ query: "tolvenmarsh" })).toContain(uid.stone);
      expect(
        await uidsIn({ query: "tolvenmarsh", collectionUID: other }),
      ).not.toContain(uid.stone);
    });

    it("describes a hit from all the caller collections", async () => {
      const { hits } = await search.searchHybrid(
        { query: "brindleshard", collectionUID: other },
        both(),
      );
      // Found by its synonym in `other`; defined in `visible`.
      expect(hits).toEqual([
        expect.objectContaining({
          uid: uid.stone,
          matchedName: "brindleshard",
          nature: "kind",
          category: "physical-object",
          definition: "that glows faintly",
          parents: [expect.objectContaining({ uid: PHYSICAL_OBJECT_UID })],
        }),
      ]);
    });

    it("still knows a value is one when its name is in that collection", async () => {
      expect(
        await uidsIn({ query: "zentrosk", collectionUID: other }),
      ).not.toContain(uid.value);
      expect(
        await uidsIn({
          query: "zentrosk",
          collectionUID: other,
          valuesOf: uid.stone,
        }),
      ).toEqual([uid.value]);
    });

    it("refuses a collection the caller can't see", async () => {
      await expect(
        search.searchHybrid(
          { query: "quorvanite secret", collectionUID: hidden },
          both(),
        ),
      ).rejects.toThrow(
        `collectionUID ${hidden} is not one of your collections`,
      );
    });
  });

  it("finds nothing with an empty scope", async () => {
    expect(await search.searchHybrid({ query: "quorvanite" }, [])).toEqual({
      hits: [],
      retrieval: { vectors: "skipped" },
    });
  });
});
