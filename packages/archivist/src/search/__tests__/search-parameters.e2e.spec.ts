import { Pool } from "pg";
import Redis from "ioredis";
import { SearchService } from "../search.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { SearchHandlers } from "../../websocket/handlers/search.handlers";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintKind,
  nonLibraryCollectionsSql,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";
import { Uid } from "@relica/types";

describe("plain searches apply each of their parameters", () => {
  const PHYSICAL_OBJECT_UID = "730044";
  const token = `prm${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
  const named = (letter: string) => `${token} ${letter}`;

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let search: SearchService;
  let own: Uid;
  let shared: Uid;
  let hidden: Uid;
  let scope: Uid[];
  let kindUid: Uid;

  const answer = (result: {
    facts: { lh_object_name: string }[];
    totalCount: unknown;
  }) => ({
    names: result.facts.map((fact) => fact.lh_object_name),
    total: result.totalCount,
  });

  const listed = (letters: string, total = letters.length) => ({
    names: [...letters].map(named),
    total,
  });

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const { factService, ...services } = await buildMethodServices(redis);
    graphService = services.graphService;
    search = new SearchService(
      graphService,
      services.cacheService,
      services.gellishBaseService,
    );
    const { rows } = await pgPool.query(nonLibraryCollectionsSql(3));
    [own, shared, hidden] = rows.map((row) => row.collection_uid);
    scope = [own, shared];

    const kind = async (letter: string, parentUid: Uid) =>
      (
        await mintKind(factService, {
          name: named(letter),
          parentUid,
          collectionUid: own,
        })
      ).uid;
    kindUid = await kind("a", PHYSICAL_OBJECT_UID);
    await kind("e", kindUid);
    await kind("f", PHYSICAL_OBJECT_UID);
    const synonym = (letter: string, collectionUid: Uid) => ({
      lh_object_uid: kindUid,
      lh_object_name: named(letter),
      rel_type_uid: "1981",
      rel_type_name: "is a synonym of",
      rh_object_uid: kindUid,
      rh_object_name: named("a"),
      collection_uid: collectionUid,
    });
    await insertFacts(factService, [
      synonym("b", shared),
      synonym("c", own),
      synonym("d", hidden),
    ]);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("text: leaves out a collection the caller can't see", async () => {
    const result = await search.searchGeneral(
      token,
      undefined,
      1,
      50,
      null,
      false,
      scope,
    );
    expect(answer(result)).toEqual(listed("abcef"));
  });

  it("text: pages, and counts every page", async () => {
    const result = await search.searchGeneral(
      token,
      undefined,
      2,
      2,
      null,
      false,
      scope,
    );
    expect(answer(result)).toEqual(listed("ce", 5));
  });

  it("text: narrows to one collection", async () => {
    const result = await search.searchGeneral(
      token,
      shared,
      1,
      50,
      null,
      false,
      scope,
    );
    expect(answer(result)).toEqual(listed("b"));
  });

  it("text: matches the whole name when asked", async () => {
    const exactly = async (term: string) =>
      answer(
        await search.searchGeneral(term, undefined, 1, 50, null, true, scope),
      );
    expect(await exactly(token)).toEqual(listed(""));
    expect(await exactly(named("c"))).toEqual(listed("c"));
  });

  it("text: is limited to a kind and its subtypes", async () => {
    const result = await search.searchGeneral(
      token,
      undefined,
      1,
      50,
      { type: "constraint", uid: kindUid },
      false,
      scope,
    );
    expect(answer(result)).toEqual(listed("abce"));
  });

  it("UID: finds a thing by each name the caller can see", async () => {
    const handlers = new SearchHandlers(search, null, null);
    const result = await handlers.handleUidSearch(
      { uid: kindUid, visibleCollections: scope },
      null,
    );
    expect(answer(result)).toEqual(listed("abc"));
  });

  it("UID: pages, and counts every page", async () => {
    const result = await search.searchKindsByUID(
      kindUid,
      undefined,
      2,
      2,
      scope,
    );
    expect(answer(result)).toEqual(listed("c", 3));
  });

  it("UID: narrows to one collection", async () => {
    const result = await search.searchKindsByUID(kindUid, shared, 1, 50, scope);
    expect(answer(result)).toEqual(listed("b"));
  });

  it("UID: leaves out a collection the caller can't see", async () => {
    const seenFrom = async (visible: Uid[]) =>
      answer(await search.searchKindsByUID(kindUid, undefined, 1, 50, visible));
    expect(await seenFrom([shared])).toEqual(listed("b"));
    expect(await seenFrom([hidden])).toEqual(listed("d"));
  });
});
