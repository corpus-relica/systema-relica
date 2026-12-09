import type { NOUSPlaceRequest } from "@relica/websocket-contracts";
import { PlacementService } from "../placement.service";
import { Uid } from "@relica/types";

/**
 * #1427: Archivist reads the spine and the nearest kinds, NOUS places, and
 * Archivist writes the cards and re-applies two of the placer's rules.
 */
const SPINE_ROWS = [
  ["730044", "physical object", "730000", "anything", ""],
  ["192806", "to occur", "730000", "anything", ""],
  ["501", "to shine", "192806", "to occur", ""],
  ["101", "artefact", "730044", "physical object", ""],
  ["102", "lamp", "101", "artefact", "that emits light"],
  ["103", "oil lamp", "102", "lamp", ""],
].map(([lh, ln, rh, rn, d]) => ({
  lh_object_uid: lh,
  lh_object_name: ln,
  rh_object_uid: rh,
  rh_object_name: rn,
  definition: d,
}));

const concept = { term: "flashlight", definition: "a small electric lamp" };

function make(opts: { place?: any; embed?: any; hits?: Uid[] } = {}) {
  const sent: NOUSPlaceRequest[] = [];
  const graph = {
    execQuery: jest.fn(async (query: string, params: any[]) =>
      query.includes("rel_type_uid = '1146'")
        ? SPINE_ROWS
        : [{ uid: "102" }, { uid: "501" }, { uid: "101" }],
    ),
  };
  const search = {
    searchHybrid: jest.fn(async () => ({
      hits: (opts.hits ?? ["102", "999", "501"]).map((uid) => ({ uid })),
      retrieval: { vectors: "used" },
    })),
  };
  const embedding = {
    embed: jest.fn(
      async () =>
        opts.embed ?? {
          ok: true,
          vectors: [[0.1, 0.2]],
          model: "openai/test@2",
          dimensions: 2,
          truncated: [],
        },
    ),
  };
  const client = {
    place: jest.fn(async (request: NOUSPlaceRequest) => {
      sent.push(request);
      return (
        opts.place ?? {
          ok: true,
          placements: [
            {
              status: "confident",
              candidates: [
                { uid: "102", probability: 0.9, isA: 0.95 },
                { uid: "101", probability: 0.05, isA: 0.99 },
              ],
              confidence: 0.93,
              noneProbability: 0.01,
              category: { name: "physical object", probability: 0.97 },
              existsAs: [],
              senseTraps: [],
            },
          ],
          model: "jev-1.13.0",
          cutoff: 0.9,
          calibrated: false,
        }
      );
    }),
  };
  const service = new PlacementService(
    graph as any,
    search as any,
    embedding as any,
    client as any,
  );
  return { service, graph, search, embedding, client, sent };
}

describe("PlacementService", () => {
  it("sends NOUS the whole spine, the verb tree to leave out, and each concept's nearest kinds", async () => {
    const { service, sent, search, graph } = make();
    await service.suggest({ concepts: [concept] }, ["1049"]);
    const { spine, concepts, excluded } = sent[0];
    expect(spine).toHaveLength(SPINE_ROWS.length);
    expect(spine["0"]).toEqual([
      "730044",
      "physical object",
      "730000",
      "anything",
      "",
    ]);
    expect(excluded).toEqual(["192806"]);
    // names: hidden or excluded kinds dropped; merged with meaning
    expect(concepts[0].found).toEqual(["102", "101"]);
    expect(concepts[0].retrieval).toEqual({ vectors: "used" });
    expect(search.searchHybrid).toHaveBeenCalledWith(
      {
        query: "flashlight",
        limit: 40,
        filter: { type: "constraint", uid: "730000" },
      },
      ["1049"],
    );
    // the meaning scan is limited to the pruned spine's kinds
    const knn = graph.execQuery.mock.calls.find(([q]) =>
      q.includes("entity_embeddings"),
    );
    expect(knn![1][2]).not.toContain("501");
    expect(knn![1][1]).toBe("openai/test@2");
  });

  it("answers candidates with cards and who judged", async () => {
    const { service } = make();
    const out = await service.suggest({ concepts: [concept] }, ["1049"]);
    expect(out.judge).toEqual({
      model: "jev-1.13.0",
      cutoff: 0.9,
      calibrated: false,
      available: true,
    });
    const a = out.answers[0];
    expect(a.status).toBe("confident");
    expect(a.candidates[0]).toMatchObject({
      uid: "102",
      name: "lamp",
      probability: 0.9,
      isA: 0.95,
    });
    expect(a.candidates[0].card.children).toEqual(["oil lamp"]);
  });

  it("is never confident without meaning search", async () => {
    const { service } = make({
      embed: { ok: false, reason: "unavailable", message: "x" },
    });
    const a = (await service.suggest({ concepts: [concept] }, ["1049"]))
      .answers[0];
    expect(a.retrieval).toEqual({ vectors: "unavailable" });
    expect(a.status).toBe("review");
  });

  it("drops a candidate outside the spine, and a dropped first one isn't confident", async () => {
    const { service } = make({
      place: {
        ok: true,
        placements: [
          {
            status: "confident",
            candidates: [
              { uid: "4242", probability: 0.9, isA: 0.9 },
              { uid: "102", probability: 0.1, isA: 0.9 },
            ],
            existsAs: [{ uid: "4242", probability: 0.8 }],
            senseTraps: [],
          },
        ],
        model: "m",
        cutoff: 0.9,
        calibrated: false,
      },
    });
    const a = (await service.suggest({ concepts: [concept] }, ["1049"]))
      .answers[0];
    expect(a.candidates.map((c) => c.uid)).toEqual(["102"]);
    expect(a.existsAs).toEqual([]);
    expect(a.status).toBe("review");
  });

  it("without NOUS answers the search's kinds, every status review", async () => {
    const { service } = make({
      place: {
        ok: false,
        reason: "unavailable",
        message: "NOUS is not connected",
      },
    });
    const out = await service.suggest({ concepts: [concept] }, ["1049"]);
    expect(out.judge).toMatchObject({
      available: false,
      calibrated: false,
      reason: "NOUS is not connected",
    });
    expect(out.answers[0].status).toBe("review");
    expect(out.answers[0].candidates.map((c) => c.uid)).toEqual(["102", "101"]);
    expect(out.answers[0].candidates[0].probability).toBeUndefined();
  });

  it("a concept the placer couldn't place keeps its search candidates", async () => {
    const { service } = make({
      place: {
        ok: true,
        placements: [
          {
            status: "review",
            candidates: [],
            existsAs: [],
            senseTraps: [],
            failed: "HTTP 500",
          },
        ],
        model: "m",
        cutoff: 0.9,
        calibrated: false,
      },
    });
    const a = (await service.suggest({ concepts: [concept] }, ["1049"]))
      .answers[0];
    expect(a).toMatchObject({ status: "review", failed: "HTTP 500" });
    expect(a.candidates.map((c) => c.uid)).toEqual(["102", "101"]);
  });

  it("reads nothing with no collections", async () => {
    const { service, graph, client } = make();
    const out = await service.suggest({ concepts: [concept] }, []);
    expect(out.answers[0]).toMatchObject({ status: "review", candidates: [] });
    expect(graph.execQuery).not.toHaveBeenCalled();
    expect(client.place).not.toHaveBeenCalled();
  });
});
