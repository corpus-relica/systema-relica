import { Pool } from "pg";
import Redis from "ioredis";
import type { NOUSPlaceRequest } from "@relica/websocket-contracts";
import { SearchService } from "../../search/search.service";
import { PlacementService } from "../placement.service";
import type { PlacementClient, PlaceResult } from "../placement-client.service";
import type { EmbeddingClient } from "../../embedding/embedding-client.service";
import { e2ePool, e2eRedis, mintKind } from "../../../test/e2e/harness";
import { buildMethodServices } from "../../../test/e2e/method-services";

/**
 * #1427: search:suggest-supertype against a real graph. The spine is the
 * caller's 1146 facts without the "to occur" verb tree; a concept's nearest
 * kinds come from names and from stored embeddings with no cut. The placer is
 * faked (NOUS's own is tested in NOUS): it proposes the first nearest kind.
 */
describe("search:suggest-supertype — E2E (#1427)", () => {
  const LAMP_PARENT = 730044; // physical object
  const MODEL = "test/fake@1536";
  const tok = () => Math.random().toString(36).slice(2, 10);
  const lampName = `lumenator${tok()}`;
  const hiddenName = `hiddenkind${tok()}`;

  let pgPool: Pool;
  let redis: Redis;
  let placement: PlacementService;
  let visible: number;
  let hiddenCollection: number;
  let lamp: number;
  let hidden: number;
  const sent: NOUSPlaceRequest[] = [];

  const unit = (hot: number) =>
    Array.from({ length: 1536 }, (_, i) => (i === hot ? 1 : 0));

  const fakeEmbed: Pick<EmbeddingClient, "embed"> = {
    async embed(texts) {
      return {
        ok: true,
        vectors: texts.map(() => unit(7)),
        model: MODEL,
        dimensions: 1536,
        truncated: [],
      };
    },
  };
  const fakePlacer: Pick<PlacementClient, "place"> = {
    async place(request): Promise<PlaceResult> {
      sent.push(request);
      return {
        ok: true,
        model: "fake",
        cutoff: 0.9,
        calibrated: false,
        placements: request.concepts.map((c) => ({
          status: "review",
          candidates: c.found
            .slice(0, 2)
            .map((uid) => ({ uid, probability: 0.5, isA: 0.9 })),
          existsAs: [],
          senseTraps: [],
        })),
      };
    },
  };

  beforeAll(async () => {
    pgPool = e2ePool();
    redis = e2eRedis();
    const services = await buildMethodServices(redis);
    const search = new SearchService(
      services.graphService,
      services.cacheService,
      services.gellishBaseService,
    );
    placement = new PlacementService(
      services.graphService,
      search,
      fakeEmbed as EmbeddingClient,
      fakePlacer as PlacementClient,
    );
    const collections = await pgPool.query(
      `SELECT DISTINCT collection_uid FROM facts WHERE collection_uid >= 1000000000 ORDER BY collection_uid LIMIT 2`,
    );
    visible = Number(collections.rows[0].collection_uid);
    hiddenCollection = Number(collections.rows[1].collection_uid);
    lamp = (
      await mintKind(services.factService, {
        name: lampName,
        parentUid: LAMP_PARENT,
        collectionUid: visible,
        partial_definition: "that gives light",
        full_definition: "is a physical object that gives light",
      })
    ).uid;
    hidden = (
      await mintKind(services.factService, {
        name: hiddenName,
        parentUid: LAMP_PARENT,
        collectionUid: hiddenCollection,
      })
    ).uid;
    // Their embeddings: the lamp is the concept's nearest kind, the hidden kind
    // nearer still (never seen), and a verb kind as near (left out).
    await pgPool.query(
      `INSERT INTO entity_embeddings (uid, embedding, source_text_hash, model_id)
       VALUES ($1, $3::vector, 'x', $5), ($2, $4::vector, 'x', $5), (191162, $4::vector, 'x', $5)
       ON CONFLICT (uid) DO UPDATE SET embedding = EXCLUDED.embedding, model_id = EXCLUDED.model_id`,
      [
        lamp,
        hidden,
        JSON.stringify(unit(7).map((v, i) => (i === 8 ? 0.2 : v))),
        JSON.stringify(unit(7)),
        MODEL,
      ],
    );
  }, 60_000);

  afterAll(async () => {
    await redis?.quit();
    await pgPool?.end();
  });

  it("reads the caller's spine and leaves the verb tree out of the search", async () => {
    sent.length = 0;
    const libraryVisible = await pgPool.query(
      `SELECT array_agg(DISTINCT collection_uid) AS c FROM facts WHERE collection_uid < 1000000000`,
    );
    const scope = [...libraryVisible.rows[0].c.map(Number), visible];
    await placement.suggest(
      {
        concepts: [
          { term: "glowstick", definition: "a stick that gives light" },
        ],
      },
      scope,
    );
    const kinds = new Set(sent[0].spine.map(([lh]) => lh));
    expect(kinds.has(lamp)).toBe(true);
    expect(kinds.has(hidden)).toBe(false);
    // the whole spine goes, with the verb tree to leave out; none of it is found
    expect(kinds.has(192806)).toBe(true);
    expect(sent[0].excluded).toEqual([192806]);
    expect(sent[0].concepts[0].found).not.toContain(191162); // "to enter", under "to occur"
    expect(kinds.has(194126)).toBe(true); // "entering", an occurrence
    expect(sent[0].spine.length).toBeGreaterThan(10_000);
  }, 60_000);

  it("finds the nearest kinds by meaning with no cut, and writes their cards", async () => {
    sent.length = 0;
    const libraryVisible = await pgPool.query(
      `SELECT array_agg(DISTINCT collection_uid) AS c FROM facts WHERE collection_uid < 1000000000`,
    );
    const scope = [...libraryVisible.rows[0].c.map(Number), visible];
    const out = await placement.suggest(
      {
        concepts: [
          { term: "glowstick", definition: "a stick that gives light" },
        ],
      },
      scope,
    );
    const found = sent[0].concepts[0];
    expect(found.retrieval).toEqual({ vectors: "used" });
    expect(found.found[0]).toBe(lamp);
    expect(found.found).not.toContain(hidden);
    expect(found.found).not.toContain(191162);
    const a = out.answers[0];
    expect(a.candidates[0]).toMatchObject({ uid: lamp, name: lampName });
    expect(a.candidates[0].card).toMatchObject({
      category: "physical-object",
      directSupertypes: ["physical object"],
      definitions: [
        {
          asKindOf: "physical object",
          text: "is a physical object that gives light",
        },
      ],
    });
    expect(a.candidates[0].card.lineage.slice(-2)).toEqual([
      "physical object",
      lampName,
    ]);
  }, 60_000);
});
