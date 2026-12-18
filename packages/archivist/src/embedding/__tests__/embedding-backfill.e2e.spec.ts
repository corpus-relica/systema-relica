import { Pool } from "pg";
import Redis from "ioredis";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { EntityRetrievalService } from "../../entity-retrieval/entity-retrieval.service";
import {
  e2ePool,
  e2eRedis,
  insertFacts,
  mintIndividual,
  mintKind,
} from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";
import {
  EmbeddingBackfillService,
  EMBEDDING_DIMENSIONS,
  WAIT_BUDGET_MS,
} from "../embedding-backfill.service";
import type { EmbedResult } from "../embedding-client.service";
import { hashEmbedText } from "../embed-text";
import { Uid } from "@relica/types";

const MODEL = "test/fake-embedder@1536";

/**
 * NOUS stand-in: a unit vector per text, with its 1 at a position taken from
 * the text's hash, so the same text always gets the same vector.
 */
class FakeEmbedder {
  texts: string[] = [];
  script: EmbedResult[] = [];
  down = false;

  async embed(texts: string[]): Promise<EmbedResult> {
    this.texts.push(...texts);
    if (this.down) {
      return {
        ok: false,
        reason: "unavailable",
        message: "NOUS is not connected",
      };
    }
    const next = this.script.shift();
    if (next) return next;
    return {
      ok: true,
      vectors: texts.map((text) => {
        const vector = new Array(EMBEDDING_DIMENSIONS).fill(0);
        vector[parseInt(hashEmbedText(text).slice(0, 8), 16) % vector.length] =
          1;
        return vector;
      }),
      model: MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      truncated: [],
    };
  }
}

/**
 * #963: the embeddings backfill on a clone, with NOUS faked. Needs migration
 * 008 in the template. Runs are scoped to the fixtures (`uids`, or a private
 * collection only they use): a full run would embed every thing in the clone;
 * pruning after a full run is covered by the unit spec.
 *
 * Fixtures use invented words:
 *   vorpalite ⊂ physical object, in a public collection, defined "is a
 *     physical object that hums", synonym hummerite (public) and secretname
 *     (in a private collection: never in its text)
 *   Dabbo's vorpalite, an individual of it
 *   privatonium ⊂ physical object, only in the private collection, with the
 *     synonym privatine there: its own collection is its text's
 *   88.5, a value of a number kind, and vorpal period, a period: never embedded
 */
describe("embeddings backfill — E2E (#963)", () => {
  const PHYSICAL_OBJECT_UID = "730044";
  const NUMBER_UID = "910132";
  const PERIOD_UID = "2064";
  /** A collection only these fixtures use, and no one's public. */
  const PRIVATE = "1999096301";

  let pgPool: Pool;
  let redis: Redis;
  let graphService: GraphServicePg;
  let backfill: EmbeddingBackfillService;
  let embedder: FakeEmbedder;
  let publicCollection: Uid;
  let factService: any;
  const uid: Record<string, Uid> = {};

  const nameFact = (
    thing: Uid,
    alias: string,
    name: string,
    collectionUid: Uid,
  ) => ({
    lh_object_uid: thing,
    lh_object_name: alias,
    rel_type_uid: "1981",
    rel_type_name: "is a synonym of",
    rh_object_uid: thing,
    rh_object_name: name,
    collection_uid: collectionUid,
  });

  const run = async (
    payload: Parameters<EmbeddingBackfillService["start"]>[0],
  ) => {
    embedder.texts = [];
    backfill.start(payload);
    return backfill.finished();
  };

  const rowOf = async (thing: Uid) =>
    (
      await pgPool.query(
        `SELECT source_text_hash, model_id, vector_dims(embedding) AS dims
         FROM entity_embeddings WHERE uid = $1`,
        [thing],
      )
    ).rows[0];

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    graphService = services.graphService;
    factService = services.factService;
    const entityRetrieval = new EntityRetrievalService(
      services.cacheService,
      graphService,
      factService,
    );
    [publicCollection] = await entityRetrieval.getPublicCollectionUids();
    embedder = new FakeEmbedder();
    backfill = new EmbeddingBackfillService(
      graphService,
      services.cacheService,
      entityRetrieval,
      embedder as any,
    );

    uid.stone = (
      await mintKind(factService, {
        name: "vorpalite",
        parentUid: PHYSICAL_OBJECT_UID,
        parentName: "physical object",
        collectionUid: publicCollection,
        partial_definition: "that hums",
        full_definition: "is a physical object that hums",
      })
    ).uid;
    uid.dabbo = (
      await mintIndividual(factService, {
        name: "Dabbo's vorpalite",
        kindUid: uid.stone,
        kindName: "vorpalite",
        collectionUid: publicCollection,
      })
    ).uid;
    uid.secret = (
      await mintKind(factService, {
        name: "privatonium",
        parentUid: PHYSICAL_OBJECT_UID,
        parentName: "physical object",
        collectionUid: PRIVATE,
      })
    ).uid;
    uid.counts = (
      await mintKind(factService, {
        name: "zibble count",
        parentUid: NUMBER_UID,
        parentName: "number",
        collectionUid: publicCollection,
      })
    ).uid;
    uid.number = (
      await mintKind(factService, {
        name: "88.5",
        parentUid: uid.counts,
        parentName: "zibble count",
        relTypeUid: "1726",
        relTypeName: "is a qualification of",
        collectionUid: publicCollection,
      })
    ).uid;
    uid.period = (
      await mintIndividual(factService, {
        name: "vorpal period",
        kindUid: PERIOD_UID,
        collectionUid: publicCollection,
      })
    ).uid;
    await insertFacts(factService, [
      nameFact(uid.stone, "hummerite", "vorpalite", publicCollection),
      nameFact(uid.stone, "secretname", "vorpalite", PRIVATE),
      nameFact(uid.secret, "privatine", "privatonium", PRIVATE),
    ]);
  }, 60000);

  afterAll(async () => {
    await graphService?.onModuleDestroy();
    redis?.disconnect();
    await pgPool?.end();
  }, 15000);

  it("embeds the given things from public text, and never numbers or time", async () => {
    const status = await run({
      uids: [uid.stone, uid.dabbo, uid.secret, uid.number, uid.period],
    });

    expect(status).toMatchObject({
      status: "complete",
      total: 3,
      embedded: 3,
      excluded: 2,
      model: MODEL,
      scope: { kind: "uids", uidCount: 5 },
    });
    expect(embedder.texts).toEqual(
      expect.arrayContaining([
        "vorpalite (hummerite): is a physical object that hums",
        "Dabbo's vorpalite: is a vorpalite",
        "privatonium (privatine): is a physical object",
      ]),
    );
    expect(embedder.texts.join(" ")).not.toContain("secretname");

    expect(await rowOf(uid.stone)).toEqual({
      source_text_hash: hashEmbedText(
        "vorpalite (hummerite): is a physical object that hums",
      ),
      model_id: MODEL,
      dims: EMBEDDING_DIMENSIONS,
    });
    expect(await rowOf(uid.number)).toBeUndefined();
    expect(await rowOf(uid.period)).toBeUndefined();
  });

  it("skips things whose text is unchanged, and re-embeds one that changed", async () => {
    const things = [uid.stone, uid.dabbo, uid.secret];
    expect(await run({ uids: things })).toMatchObject({
      embedded: 0,
      skipped: 3,
    });

    await insertFacts(factService, [
      nameFact(
        uid.dabbo,
        "Dabbo's stone",
        "Dabbo's vorpalite",
        publicCollection,
      ),
    ]);
    expect(await run({ uids: things })).toMatchObject({
      embedded: 1,
      skipped: 2,
    });
    expect(embedder.texts).toEqual([
      "preflight",
      "Dabbo's vorpalite (Dabbo's stone): is a vorpalite",
    ]);
  });

  it("re-embeds everything asked for when forced", async () => {
    expect(
      await run({ uids: [uid.stone, uid.dabbo], force: true }),
    ).toMatchObject({ embedded: 2, skipped: 0 });
  });

  it("refreshes the things with any fact in a collection", async () => {
    const status = await run({ collectionUid: PRIVATE, force: true });

    // vorpalite has only a synonym there; privatonium is defined there.
    expect(status).toMatchObject({
      status: "complete",
      total: 2,
      embedded: 2,
      pruned: 0,
      scope: { kind: "collection", collectionUid: PRIVATE },
    });
  });

  it("drops the backfill queued behind one that fails for want of a key", async () => {
    embedder.texts = [];
    embedder.script = [
      { ok: false, reason: "not_configured", message: "no OPENAI_API_KEY" },
    ];
    backfill.start({ uids: [uid.stone] });
    backfill.queue({ uids: [uid.stone, uid.dabbo], force: true });

    const status = await backfill.finished();

    expect(status).toMatchObject({
      status: "error",
      scope: { kind: "uids", uidCount: 1 },
    });
    expect(status.error).toContain("not_configured");
    expect(embedder.texts).toEqual(["preflight"]);
  });

  it("still runs the backfill queued behind one that fails for another reason", async () => {
    embedder.texts = [];
    embedder.script = [
      {
        ok: true,
        vectors: [[1, 0, 0]],
        model: MODEL,
        dimensions: 3,
        truncated: [],
      },
    ];
    backfill.start({ uids: [uid.stone] });
    backfill.queue({ uids: [uid.stone, uid.dabbo], force: true });

    const status = await backfill.finished();

    expect(status).toMatchObject({
      status: "complete",
      embedded: 2,
      scope: { kind: "uids", uidCount: 2, force: true },
    });
    expect(embedder.texts.filter((t) => t === "preflight")).toHaveLength(2);
  });

  it("gives up waiting for NOUS without deleting a stored row, and drops the queued backfill", async () => {
    const stored = await rowOf(uid.stone);
    const countRows = async () =>
      (await pgPool.query("SELECT count(*)::int AS n FROM entity_embeddings"))
        .rows[0].n;
    const rowsBefore = await countRows();
    const { now, sleep } = backfill;
    let clock = 0;
    backfill.now = () => clock;
    backfill.sleep = async (ms) => {
      clock += ms;
    };
    embedder.texts = [];
    embedder.down = true;
    try {
      backfill.start({});
      backfill.queue({ uids: [uid.stone, uid.dabbo], force: true });

      const status = await backfill.finished();

      expect(status).toMatchObject({
        status: "error",
        pruned: 0,
        scope: { kind: "all", force: false },
      });
      expect(status.error).toContain("Gave up");
      expect(clock).toBeLessThanOrEqual(WAIT_BUDGET_MS + 5_000);
      expect(new Set(embedder.texts)).toEqual(new Set(["preflight"]));
      expect(await rowOf(uid.stone)).toEqual(stored);
      expect(await countRows()).toBe(rowsBefore);
    } finally {
      embedder.down = false;
      backfill.now = now;
      backfill.sleep = sleep;
    }
  });

  it("serves nearest-neighbour search through the HNSW index", async () => {
    const own = await pgPool.query(
      "SELECT embedding::text AS v FROM entity_embeddings WHERE uid = $1",
      [uid.stone],
    );
    const client = await pgPool.connect();
    try {
      await client.query("SET enable_seqscan = off");
      const plan = await client.query(
        "EXPLAIN SELECT uid FROM entity_embeddings ORDER BY embedding <=> $1::vector LIMIT 5",
        [own.rows[0].v],
      );
      expect(plan.rows.map((r) => r["QUERY PLAN"]).join("\n")).toContain(
        "idx_entity_embeddings_hnsw",
      );
      const nearest = await client.query(
        "SELECT uid FROM entity_embeddings ORDER BY embedding <=> $1::vector LIMIT 1",
        [own.rows[0].v],
      );
      expect(nearest.rows[0].uid).toBe(uid.stone);
    } finally {
      client.release();
    }
  });
});
