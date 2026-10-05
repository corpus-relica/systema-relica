import { Pool } from "pg";
import Redis from "ioredis";
import { SearchService } from "../search.service";
import { QueryEmbedder } from "../query-embedder.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { FactService } from "../../fact/fact.service";
import {
  EMBEDDING_DIMENSIONS,
  storeEmbeddings,
} from "../../embedding/embed-sync";
import type { EmbedResult } from "../../embedding/embedding-client.service";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

const MODEL = "test/fake-embedder@1536";

/** A unit vector from weights on the first axes. */
const unit = (...weights: number[]) => {
  const vector = new Array(EMBEDDING_DIMENSIONS).fill(0);
  weights.forEach((w, i) => (vector[i] = w));
  const norm = Math.sqrt(vector.reduce((s, x) => s + x * x, 0));
  return vector.map((x) => x / norm);
};

/** NOUS stand-in for the term: every query points along the first axis. */
class FakeEmbedder {
  calls: string[][] = [];
  async embed(texts: string[]): Promise<EmbedResult> {
    this.calls.push(texts);
    return {
      ok: true,
      vectors: texts.map(() => unit(1)),
      model: MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      truncated: [],
    };
  }
}

/**
 * #965: search:hybrid's meaning matches on the file's clone, with stored
 * vectors set by hand (similarity to the term = the first axis's weight) and
 * NOUS faked. Fixtures use invented words, so no name matches the term
 * "orbwhistle": every hit here is a meaning match.
 *
 *   plimsorb (1.0), skirvel (0.6), dravnik (0.2, under the cut)
 *   plimsorb secret (1.0) in a hidden collection
 *   vorlish (0.9), a value of plimsorb
 *   Dabbo's plimsorb (0.8), an individual of plimsorb
 *   kestrune (0.7) in a second visible collection
 *   glimmet (1.0) stored by another model
 *   120 hidden "fogwisp" kinds (0.95) crowding the nearest neighbours
 */
describe("search:hybrid meaning matches — E2E (#965)", () => {
  const PHYSICAL_OBJECT_UID = 730044;
  const TERM = "orbwhistle";

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let factService: FactService;
  let search: SearchService;
  let embedder: FakeEmbedder;
  let visible: number;
  let hidden: number;
  let other: number;
  const uid: Record<string, number> = {};
  const fog: number[] = [];

  const store = async (thing: number, vector: number[], model = MODEL) => {
    await storeEmbeddings(
      graphService,
      [
        {
          uid: thing,
          text: "",
          hash: `h${thing}`,
          storedHash: null,
          storedModel: null,
        },
      ],
      [vector],
      model,
    );
  };

  const find = (
    input: Partial<Parameters<SearchService["searchHybrid"]>[0]> = {},
    scope = [visible, other],
  ) => search.searchHybrid({ query: TERM, limit: 50, ...input }, scope);
  const uids = async (
    input: Partial<Parameters<SearchService["searchHybrid"]>[0]> = {},
    scope?: number[],
  ) => (await find(input, scope)).hits.map((hit) => hit.uid);

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    factService = services.factService;
    embedder = new FakeEmbedder();
    const queryEmbedder = new QueryEmbedder(embedder as any);
    queryEmbedder.deadlineMs = 5000;
    search = new SearchService(
      graphService,
      services.cacheService,
      services.gellishBaseService,
      queryEmbedder,
    );

    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts
       WHERE collection_uid IS NOT NULL AND collection_uid > 0
       ORDER BY collection_uid LIMIT 3`,
    );
    [visible, hidden, other] = collections.rows.map((row) =>
      Number(row.collection_uid),
    );

    const kind = async (key: string, name: string, collectionUid = visible) =>
      (uid[key] = (
        await mintKind(factService, {
          name,
          parentUid: PHYSICAL_OBJECT_UID,
          parentName: "physical object",
          collectionUid,
        })
      ).uid);
    await kind("plimsorb", "plimsorb");
    await kind("skirvel", "skirvel");
    await kind("dravnik", "dravnik");
    await kind("secret", "plimsorb secret", hidden);
    await kind("kestrune", "kestrune", other);
    await kind("glimmet", "glimmet");
    uid.vorlish = (
      await mintKind(factService, {
        name: "vorlish",
        parentUid: uid.plimsorb,
        parentName: "plimsorb",
        collectionUid: visible,
        relTypeUid: 1726,
        relTypeName: "is a qualification of",
      })
    ).uid;
    uid.dabbo = (
      await mintIndividual(factService, {
        name: "Dabbo's plimsorb",
        kindUid: uid.plimsorb,
        kindName: "plimsorb",
        collectionUid: visible,
      })
    ).uid;

    // 120 hidden near neighbours, more than the scan's 100 candidates.
    for (const batch of [0, 1]) {
      const rows = await insertFacts(
        factService,
        Array.from({ length: 60 }, (_, i) => ({
          lh_object_uid: i + 1,
          lh_object_name: `fogwisp ${batch * 60 + i}`,
          rel_type_uid: 1146,
          rel_type_name: "is a specialization of",
          rh_object_uid: PHYSICAL_OBJECT_UID,
          rh_object_name: "physical object",
          collection_uid: hidden,
        })),
      );
      fog.push(...rows.map((row) => Number(row.lh_object_uid)));
    }

    await store(uid.plimsorb, unit(1));
    await store(uid.skirvel, unit(0.6, 0.8));
    await store(uid.dravnik, unit(0.2, 0.98));
    await store(uid.secret, unit(1));
    await store(uid.vorlish, unit(0.9, 0.436));
    await store(uid.dabbo, unit(0.8, 0.6));
    await store(uid.kestrune, unit(0.7, 0.714));
    await store(uid.glimmet, unit(1), "other/model@1536");
    for (const [i, thing] of fog.entries()) {
      await store(thing, unit(0.95, 0.312, i / 1000));
    }
  });

  afterAll(async () => {
    await pgPool.end();
    redis.disconnect();
  });

  it("finds things by meaning, most similar first, and says so", async () => {
    const { hits, retrieval } = await find();

    expect(retrieval).toEqual({ vectors: "used" });
    expect(hits.map((h) => h.uid)).toEqual([
      uid.plimsorb,
      uid.dabbo,
      uid.kestrune,
      uid.skirvel,
    ]);
    expect(hits[0]).toMatchObject({
      name: "plimsorb",
      matchedName: "plimsorb",
      matchedVia: 1146,
      nature: "kind",
      parents: [{ uid: PHYSICAL_OBJECT_UID, via: 1146 }],
    });
    expect(hits[0].sources.vector).toBeCloseTo(1, 5);
    expect(hits[0].sources.trgm).toBeUndefined();
    expect(embedder.calls).toContainEqual([TERM]);
  });

  it("never shows a thing from a collection the caller can't see, however near", async () => {
    const found = await uids();
    expect(found).not.toContain(uid.secret);
    expect(found.filter((u) => fog.includes(u))).toEqual([]);
  });

  it("finds the caller's things past hidden near neighbours that fill the scan", async () => {
    expect(await uids({ limit: 2 })).toEqual([uid.plimsorb, uid.dabbo]);
  });

  it("finds nothing below the cut", async () => {
    expect(await uids()).not.toContain(uid.dravnik);
  });

  it("compares only rows stored by the term vector's model", async () => {
    expect(await uids()).not.toContain(uid.glimmet);
  });

  it("leaves values out unless asked for one kind's values", async () => {
    expect(await uids()).not.toContain(uid.vorlish);
    expect(await uids({ valuesOf: uid.plimsorb })).toEqual([uid.vorlish]);
  });

  it("lists only individuals for individuals-of", async () => {
    expect(
      await uids({ filter: { type: "individuals-of", uid: uid.plimsorb } }),
    ).toEqual([uid.dabbo]);
  });

  it("keeps to a constraint's kinds", async () => {
    expect(
      await uids({ filter: { type: "constraint", uid: uid.skirvel } }),
    ).toEqual([uid.skirvel]);
  });

  it("counts a meaning match narrowed to a collection only if it is defined there", async () => {
    expect(await uids({ collectionUID: other })).toEqual([uid.kestrune]);
  });

  it("finds nothing by meaning for an empty scope, and asks no one", async () => {
    const asked = embedder.calls.length;
    expect(await find({}, [])).toEqual({
      hits: [],
      retrieval: { vectors: "skipped" },
    });
    expect(embedder.calls).toHaveLength(asked);
  });

  it("answers by name only with vectors: false", async () => {
    expect(await find({ vectors: false })).toEqual({
      hits: [],
      retrieval: { vectors: "skipped" },
    });
  });
});
