import { SearchService } from "../search.service";
import {
  entityDefinitionsQuery,
  hybridSearchQuery,
  VECTOR_SEARCH_SETTINGS,
  vectorSearchQuery,
} from "../../graph/queries.pg";
import { Uid } from "@relica/types";

// #959: search:hybrid's inputs become the ranked query's parameters.
describe("SearchService.searchHybrid", () => {
  let graph: { execQuery: jest.Mock; transformResult: jest.Mock };
  let cache: { allDescendantsOf: jest.Mock };
  let gellish: { getEntitiesMetadata: jest.Mock };
  let service: SearchService;

  const VISIBLE = ["1049", "1000006985"];
  // A few subtypes per family, like dev's.
  const CONES: Record<Uid, Uid[]> = {
    1146: ["1726"],
    1225: ["5020"],
    1980: ["1981", "5523"],
    910132: ["928234"],
    2034: ["927723"],
    4690: ["1000000023"],
    550023: [],
    2064: [],
    790229: ["550003", "910132", "928234"],
    550003: [],
    100: ["200", "300"],
    300: [],
  };

  beforeEach(() => {
    graph = {
      execQuery: jest.fn().mockResolvedValue([]),
      transformResult: jest.fn((row) => row),
    };
    cache = {
      allDescendantsOf: jest.fn(async (uid: Uid) => CONES[uid] ?? []),
    };
    gellish = {
      getEntitiesMetadata: jest.fn().mockResolvedValue({ entities: [] }),
    };
    service = new SearchService(graph as any, cache as any, gellish as any);
  });

  const params = () => {
    expect(graph.execQuery).toHaveBeenCalledTimes(1);
    const [sql, values] = graph.execQuery.mock.calls[0];
    expect(sql).toBe(hybridSearchQuery);
    const [
      query,
      relTypes,
      nameRelTypes,
      visible,
      match,
      cone,
      individualsOnly,
      individualKinds,
      valueKinds,
      numberKinds,
      temporalKinds,
      limit,
      matchCollections,
      informationKinds,
    ] = values;
    return {
      query,
      relTypes,
      nameRelTypes,
      visible,
      match,
      cone,
      individualsOnly,
      individualKinds,
      valueKinds,
      numberKinds,
      temporalKinds,
      limit,
      matchCollections,
      informationKinds,
    };
  };

  it("searches every name, fuzzily, in the caller collections", async () => {
    await service.searchHybrid({ query: "  bicycel " }, VISIBLE);

    const p = params();
    expect(p.query).toBe("bicycel");
    expect(p.relTypes).toEqual([
      "1146",
      "1726",
      "1225",
      "5020",
      "1980",
      "1981",
      "5523",
    ]);
    expect(p.nameRelTypes).toEqual(["1980", "1981", "5523"]);
    expect(p.visible).toEqual(VISIBLE);
    expect(p.match).toBe("fuzzy");
    expect(p.cone).toBeNull();
    expect(p.individualsOnly).toBe(false);
    expect(p.valueKinds).toBeNull();
    expect(p.limit).toBe(20);
    expect(p.matchCollections).toBeNull();
    // Pieces of information are values, found by default (#1186).
    expect(p.informationKinds).toEqual(["970002"]);
  });

  describe("narrowed to one collection (#1217)", () => {
    it("matches names in that collection only, and still checks what things are in all of them", async () => {
      await service.searchHybrid(
        { query: "car", collectionUID: "1000006985" },
        VISIBLE,
      );

      const p = params();
      expect(p.matchCollections).toEqual(["1000006985"]);
      expect(p.visible).toEqual(VISIBLE);
    });

    it("describes the hits from all the caller collections", async () => {
      graph.execQuery.mockImplementation(async (sql: string) =>
        sql === hybridSearchQuery
          ? [
              {
                uid: "7",
                name: "car",
                matched_name: "car",
                via: "1146",
                score: 1,
              },
            ]
          : [],
      );

      await service.searchHybrid(
        { query: "car", collectionUID: "1000006985" },
        VISIBLE,
      );

      expect(gellish.getEntitiesMetadata).toHaveBeenCalledWith(["7"], VISIBLE);
      expect(graph.execQuery).toHaveBeenCalledWith(entityDefinitionsQuery, [
        ["7"],
        VISIBLE,
      ]);
    });

    it("refuses a collection the caller can't see, without a query", async () => {
      await expect(
        service.searchHybrid({ query: "car", collectionUID: "4242" }, VISIBLE),
      ).rejects.toThrow("collectionUID 4242 is not one of your collections");
      expect(graph.execQuery).not.toHaveBeenCalled();
    });
  });

  it("matches at the 0.5 trigram threshold, set for the query (#953)", async () => {
    await service.searchHybrid({ query: "voltge" }, VISIBLE);

    expect(graph.execQuery.mock.calls[0][2]).toEqual({
      "pg_trgm.word_similarity_threshold": "0.5",
    });
  });

  it("passes the number and temporal kinds with their subtypes", async () => {
    await service.searchHybrid({ query: "car" }, VISIBLE);

    const p = params();
    expect(p.numberKinds).toEqual([
      "910132",
      "928234",
      "2034",
      "927723",
      "4690",
      "1000000023",
    ]);
    expect(p.temporalKinds).toEqual(["550571", "553136", "550023", "2064"]);
  });

  it("matches a term under 3 letters by the start of a name", async () => {
    await service.searchHybrid({ query: "ox" }, VISIBLE);

    expect(params().match).toBe("prefix");
  });

  it("restricts to a constraint's kind and subtypes, minus excluded ones", async () => {
    await service.searchHybrid(
      {
        query: "car",
        filter: { type: "constraint", uid: "100", exclude: ["300"] },
      },
      VISIBLE,
    );

    expect(params().cone).toEqual(["100", "200"]);
  });

  it("lists only individuals of a kind and its subtypes", async () => {
    await service.searchHybrid(
      { query: "car", filter: { type: "individuals-of", uid: "100" } },
      VISIBLE,
    );

    const p = params();
    expect(p.individualsOnly).toBe(true);
    expect(p.individualKinds).toEqual(["100", "200", "300"]);
    expect(p.cone).toBeNull();
  });

  it('lists individuals of any kind for 730000 "anything"', async () => {
    await service.searchHybrid(
      { query: "car", filter: { type: "individuals-of", uid: "730000" } },
      VISIBLE,
    );

    const p = params();
    expect(p.individualsOnly).toBe(true);
    expect(p.individualKinds).toBeNull();
  });

  it("searches one kind's values, with its subtypes, fuzzily", async () => {
    await service.searchHybrid({ query: "gren", valuesOf: "790229" }, VISIBLE);

    const p = params();
    expect(p.valueKinds).toEqual(["790229", "550003", "910132", "928234"]);
    expect(p.match).toBe("fuzzy");
  });

  it("matches a number kind's values by exact name only", async () => {
    await service.searchHybrid({ query: "3.4", valuesOf: "928234" }, VISIBLE);

    expect(params().match).toBe("exact");
  });

  it.each([
    [0, 1],
    [7, 7],
    [500, 100],
  ])("takes limit %p as %p", async (limit, expected) => {
    await service.searchHybrid({ query: "car", limit }, VISIBLE);

    expect(params().limit).toBe(expected);
  });

  describe("each hit", () => {
    const ROW = {
      uid: "790262",
      name: "location",
      matched_name: "locality",
      via: "1981",
      score: 1,
    };

    beforeEach(() => {
      graph.execQuery.mockImplementation(async (sql: string) =>
        sql === hybridSearchQuery
          ? [ROW, { ...ROW, uid: "12345", name: "ghost" }]
          : [
              {
                uid: "790262",
                definition: "is a(n) aspect that …",
                parents: [
                  { uid: "790229", name: "aspect", via: "1146" },
                  { uid: "790229", name: "aspect", via: "1146" },
                  { uid: "790229", name: "aspect", via: "1726" },
                ],
              },
            ],
      );
      gellish.getEntitiesMetadata.mockResolvedValue({
        entities: [{ uid: "790262", nature: "kind", category: "aspect" }],
      });
    });

    it("says what the thing is and carries its definition and parents", async () => {
      const { hits } = await service.searchHybrid(
        { query: "locality" },
        VISIBLE,
      );

      expect(hits[0]).toEqual({
        uid: "790262",
        name: "location",
        matchedName: "locality",
        matchedVia: "1981",
        nature: "kind",
        category: "aspect",
        definition: "is a(n) aspect that …",
        // A parent reached twice by the same relation is listed once (#1208).
        parents: [
          { uid: "790229", name: "aspect", via: "1146" },
          { uid: "790229", name: "aspect", via: "1726" },
        ],
        score: 1,
        sources: { trgm: 1 },
      });
    });

    it('marks a thing it can tell nothing about "anything", with no definition or parents', async () => {
      const { hits } = await service.searchHybrid(
        { query: "locality" },
        VISIBLE,
      );

      expect(hits[1]).toMatchObject({
        uid: "12345",
        nature: "anything",
        category: "anything",
        definition: "",
        parents: [],
      });
    });

    it("looks both up once, for all hits, in the caller collections", async () => {
      await service.searchHybrid({ query: "locality" }, VISIBLE);

      expect(gellish.getEntitiesMetadata).toHaveBeenCalledTimes(1);
      expect(gellish.getEntitiesMetadata).toHaveBeenCalledWith(
        ["790262", "12345"],
        VISIBLE,
      );
      const definitionCalls = graph.execQuery.mock.calls.filter(
        ([sql]) => sql === entityDefinitionsQuery,
      );
      expect(definitionCalls).toEqual([
        [entityDefinitionsQuery, [["790262", "12345"], VISIBLE]],
      ]);
    });

    it("looks nothing up when nothing is found", async () => {
      graph.execQuery.mockResolvedValue([]);

      // Built without a QueryEmbedder: names only, and it says so (#965).
      expect(await service.searchHybrid({ query: "zzz" }, VISIBLE)).toEqual({
        hits: [],
        retrieval: { vectors: "unavailable" },
      });
      expect(gellish.getEntitiesMetadata).not.toHaveBeenCalled();
      expect(graph.execQuery).toHaveBeenCalledTimes(1);
    });
  });

  it.each([
    ["an empty scope", { query: "car" }, []],
    ["no scope", { query: "car" }, undefined],
    ["a blank term", { query: "   " }, VISIBLE],
    [
      "a constraint left empty by exclude",
      {
        query: "car",
        filter: { type: "constraint", uid: "100", exclude: ["100"] },
      },
      VISIBLE,
    ],
    [
      "individuals-of left empty by exclude",
      {
        query: "car",
        filter: { type: "individuals-of", uid: "100", exclude: ["100"] },
      },
      VISIBLE,
    ],
  ])("finds nothing and queries nothing with %s", async (_l, input, scope) => {
    expect(await service.searchHybrid(input, scope)).toEqual({
      hits: [],
      retrieval: { vectors: "skipped" },
    });
    expect(graph.execQuery).not.toHaveBeenCalled();
  });

  it("refuses an invalid filter", async () => {
    await expect(
      service.searchHybrid(
        { query: "car", filter: { type: "subtypes", uid: "1" } },
        VISIBLE,
      ),
    ).rejects.toThrow("Invalid search filter");
    expect(graph.execQuery).not.toHaveBeenCalled();
  });

  // #965: meaning matches from the stored embeddings, names first.
  describe("meaning matches", () => {
    const MODEL = "openai/text-embedding-3-large@1536";
    const VECTOR = [0.6, 0.8];
    let embedder: { vectorOf: jest.Mock };
    let nameRows: any[];
    let meaningRows: any[];

    beforeEach(() => {
      embedder = {
        vectorOf: jest.fn(async () => ({
          ok: true,
          vector: VECTOR,
          model: MODEL,
        })),
      };
      nameRows = [];
      meaningRows = [];
      graph.execQuery.mockImplementation(async (sql: string) =>
        sql === hybridSearchQuery
          ? nameRows
          : sql === vectorSearchQuery
            ? meaningRows
            : [],
      );
      service = new SearchService(
        graph as any,
        cache as any,
        gellish as any,
        embedder as any,
      );
    });

    const vectorCalls = () =>
      graph.execQuery.mock.calls.filter(([sql]) => sql === vectorSearchQuery);
    const nameRow = (uid: Uid, score: number) => ({
      uid,
      name: `name ${uid}`,
      matched_name: `name ${uid}`,
      via: "1146",
      score,
    });

    it("compares the term's vector with the stored ones under the same rules", async () => {
      await service.searchHybrid(
        {
          query: "passenger",
          filter: { type: "constraint", uid: "100", exclude: ["300"] },
          valuesOf: "790229",
          collectionUID: "1000006985",
        },
        VISIBLE,
      );

      expect(embedder.vectorOf).toHaveBeenCalledWith("passenger");
      expect(vectorCalls()).toHaveLength(1);
      const [, values, settings] = vectorCalls()[0];
      expect(values).toEqual([
        JSON.stringify(VECTOR),
        MODEL,
        100,
        VISIBLE,
        ["100", "200"],
        false,
        null,
        ["790229", "550003", "910132", "928234"],
        ["910132", "928234", "2034", "927723", "4690", "1000000023"],
        ["550571", "553136", "550023", "2064"],
        ["1000006985"],
        0.35,
        ["970002"],
      ]);
      expect(settings).toEqual(VECTOR_SEARCH_SETTINGS);
    });

    it("puts names first and says meaning matches were used", async () => {
      nameRows = [nameRow("1", 1), nameRow("2", 0.55)];
      meaningRows = [
        { uid: "9", name: "car", via: "1146", similarity: 0.56 },
        { uid: "1", name: "name 1", via: "1146", similarity: 0.5 },
      ];

      const { hits, retrieval } = await service.searchHybrid(
        { query: "passenger" },
        VISIBLE,
      );

      expect(retrieval).toEqual({ vectors: "used" });
      expect(hits.map((h) => h.uid)).toEqual(["1", "9", "2"]);
      expect(hits[0].sources).toEqual({ trgm: 1, vector: 0.5 });
      expect(hits[1]).toMatchObject({
        name: "car",
        matchedName: "car",
        matchedVia: "1146",
        sources: { vector: 0.56 },
      });
    });

    it.each([
      ["vectors: false", { query: "passenger", vectors: false }],
      ["a term under 3 letters", { query: "ox" }],
      ["a number", { query: "3.40" }],
      ["a number kind's values", { query: "3.4", valuesOf: "928234" }],
    ])("skips them for %s, without asking NOUS", async (_l, input) => {
      const { retrieval } = await service.searchHybrid(input as any, VISIBLE);

      expect(retrieval).toEqual({ vectors: "skipped" });
      expect(embedder.vectorOf).not.toHaveBeenCalled();
      expect(vectorCalls()).toHaveLength(0);
    });

    it("skips them when the strong name matches fill the answer", async () => {
      nameRows = [nameRow("1", 1), nameRow("2", 0.9)];

      const { hits, retrieval } = await service.searchHybrid(
        { query: "car", limit: 2 },
        VISIBLE,
      );

      expect(retrieval).toEqual({ vectors: "skipped" });
      expect(hits.map((h) => h.uid)).toEqual(["1", "2"]);
      expect(vectorCalls()).toHaveLength(0);
    });

    it("answers with names only when there is no vector", async () => {
      embedder.vectorOf.mockResolvedValue({
        ok: false,
        why: "slow",
        message: "No vector within 800 ms",
      });
      nameRows = [nameRow("2", 0.55)];

      const { hits, retrieval } = await service.searchHybrid(
        { query: "passenger" },
        VISIBLE,
      );

      expect(retrieval).toEqual({ vectors: "unavailable" });
      expect(hits.map((h) => h.uid)).toEqual(["2"]);
      expect(vectorCalls()).toHaveLength(0);
    });

    it("answers with names only when the vector search fails, e.g. no embeddings table", async () => {
      nameRows = [nameRow("2", 0.55)];
      graph.execQuery.mockImplementation(async (sql: string) => {
        if (sql === vectorSearchQuery) {
          throw new Error('relation "entity_embeddings" does not exist');
        }
        return sql === hybridSearchQuery ? nameRows : [];
      });

      const { hits, retrieval } = await service.searchHybrid(
        { query: "passenger" },
        VISIBLE,
      );

      expect(retrieval).toEqual({ vectors: "unavailable" });
      expect(hits.map((h) => h.uid)).toEqual(["2"]);
    });

    it("never asks NOUS for an empty scope", async () => {
      await service.searchHybrid({ query: "passenger" }, []);

      expect(embedder.vectorOf).not.toHaveBeenCalled();
      expect(graph.execQuery).not.toHaveBeenCalled();
    });
  });
});
