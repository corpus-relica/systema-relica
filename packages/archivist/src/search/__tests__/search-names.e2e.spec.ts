import { Pool } from "pg";
import Redis from "ioredis";
import { SearchService } from "../search.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #959: the general search reads every name a thing has, the naming family
 * (1980) with its subtypes, not just the synonym. A symbol stored the
 * library's way ("megaohm is symbolised by Mohm", 5523) carries the symbol
 * on the right, so it is found by the symbol, never by the thing's own name.
 *
 * Fixture: one kind K ⊂ physical object with a synonym, an abbreviation, a
 * code and a library-style symbol, all named with one unique token.
 */
describe("general search over every name — E2E (#959)", () => {
  const PHYSICAL_OBJECT_UID = 730044;
  const token = `nm${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const names = {
    own: `${token} kind`,
    synonym: `${token} synonym`,
    abbreviation: `${token}AB`,
    code: `${token}CD`,
    symbol: `${token}SY`,
  };

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let search: SearchService;
  let visible: number;
  let kindUid: number;

  const find = (term: string, exact = false) =>
    search.searchGeneral(term, 0, 1, 50, null, exact, [visible]);

  const rows = (result: {
    facts: { lh_object_uid: number | string; rel_type_uid: number | string }[];
  }) =>
    result.facts.map((fact) => ({
      uid: Number(fact.lh_object_uid),
      rel: Number(fact.rel_type_uid),
    }));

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
       ORDER BY collection_uid LIMIT 1`,
    );
    visible = Number(collections.rows[0].collection_uid);

    const { factService } = services;
    kindUid = (
      await mintKind(factService, {
        name: names.own,
        parentUid: PHYSICAL_OBJECT_UID,
        collectionUid: visible,
      })
    ).uid;
    const nameFact = (
      relTypeUid: number,
      relTypeName: string,
      lhName: string,
      rhName = names.own,
    ) => ({
      lh_object_uid: kindUid,
      lh_object_name: lhName,
      rel_type_uid: relTypeUid,
      rel_type_name: relTypeName,
      rh_object_uid: kindUid,
      rh_object_name: rhName,
      collection_uid: visible,
    });
    await insertFacts(factService, [
      nameFact(1981, "is a synonym of", names.synonym),
      nameFact(1982, "is an abbreviation of", names.abbreviation),
      nameFact(1983, "is a code for", names.code),
      // The library's reading: own name on the left, the symbol on the right.
      nameFact(5523, "is symbolised by", names.own, names.symbol),
    ]);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it.each([
    ["its synonym", names.synonym, 1981],
    ["its abbreviation", names.abbreviation, 1982],
    ["its code", names.code, 1983],
    ["its symbol, stored on the right", names.symbol, 5523],
  ])("finds the kind by %s", async (_label, term, rel) => {
    expect(rows(await find(term))).toEqual([{ uid: kindUid, rel }]);
  });

  it("finds a symbol by exact match too", async () => {
    expect(rows(await find(names.symbol, true))).toEqual([
      { uid: kindUid, rel: 5523 },
    ]);
  });

  it("treats % and _ in an exact search as plain characters", async () => {
    // As wildcards, "<token>A_" and "<token>%B" would both match "<token>AB".
    expect(rows(await find(`${token}A_`, true))).toEqual([]);
    expect(rows(await find(`${token}%B`, true))).toEqual([]);
    expect(rows(await find(names.abbreviation.toLowerCase(), true))).toEqual([
      { uid: kindUid, rel: 1982 },
    ]);
  });

  it("doesn't count the symbol row as a match for the kind's own name", async () => {
    const rels = rows(await find(names.own, true)).map((row) => row.rel);
    expect(rels).toContain(1146);
    expect(rels).not.toContain(5523);
  });
});
