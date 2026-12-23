import { SearchService } from "../search.service";
import {
  countIndividualsOfKindsQuery,
  countTextSearchQuery,
  countUIDSearchQuery,
  uidSearchQuery,
  individualsOfKindsQuery,
  nameTextOf,
  textSearchQuery,
} from "../../graph/queries.pg";
import { Uid } from "@relica/types";

// #1104: a picker restricted to a kind lists either the kind and its
// subtypes, or the individuals classified under them.
describe("SearchService pickers restricted to a kind", () => {
  let graph: { execQuery: jest.Mock; transformResult: jest.Mock };
  let cache: { allDescendantsOf: jest.Mock };
  const gellish = { getEntitiesMetadata: jest.fn() };
  let service: SearchService;

  const VISIBLE = ["1049", "1000006985"];
  // The naming families' subtypes, a few of dev's (#959).
  const FAMILIES: Record<Uid, Uid[]> = {
    1146: ["1726", "5277"],
    1726: ["5604"],
    1225: ["5020"],
    1980: ["1981", "1982", "5523"],
  };
  const ALL_NAMES = [
    "1146",
    "1726",
    "5277",
    "1225",
    "5020",
    "1980",
    "1981",
    "1982",
    "5523",
  ];

  beforeEach(() => {
    graph = {
      execQuery: jest.fn().mockResolvedValue([]),
      transformResult: jest.fn((row) => row),
    };
    cache = { allDescendantsOf: jest.fn().mockResolvedValue([]) };
    service = new SearchService(graph as any, cache as any, gellish as any);
  });

  const queryCalls = (query: string) =>
    graph.execQuery.mock.calls.filter(([sql]) => sql === query);

  describe("individuals-of", () => {
    it("queries the individuals of the kind and all its subtypes", async () => {
      cache.allDescendantsOf.mockResolvedValue(["200", "300"]);
      graph.execQuery.mockImplementation(async (sql) =>
        sql === countIndividualsOfKindsQuery
          ? [{ total: 1 }]
          : [{ fact_uid: "9", lh_object_uid: "7", rh_object_uid: "200" }],
      );

      const result = await service.searchGeneral(
        "bob",
        undefined,
        2,
        10,
        { type: "individuals-of", uid: "100" },
        false,
        VISIBLE,
      );

      expect(cache.allDescendantsOf).toHaveBeenCalledWith("100");
      expect(queryCalls(individualsOfKindsQuery)[0][1]).toEqual([
        ["100", "200", "300"],
        "bob",
        "",
        VISIBLE,
        10,
        10,
      ]);
      expect(queryCalls(countIndividualsOfKindsQuery)[0][1]).toEqual([
        ["100", "200", "300"],
        "bob",
        "",
        VISIBLE,
      ]);
      expect(result).toEqual({
        facts: [{ fact_uid: "9", lh_object_uid: "7", rh_object_uid: "200" }],
        totalCount: 1,
      });
      expect(queryCalls(textSearchQuery)).toHaveLength(0);
    });

    it("includes the kind itself when it has no subtypes", async () => {
      await service.searchGeneral(
        "",
        undefined,
        1,
        10,
        { type: "individuals-of", uid: "100" },
        false,
        VISIBLE,
      );

      expect(queryCalls(individualsOfKindsQuery)[0][1][0]).toEqual(["100"]);
    });

    it('lists every individual for 730000 "anything", without a cone', async () => {
      await service.searchGeneral(
        "",
        undefined,
        1,
        10,
        { type: "individuals-of", uid: "730000" },
        false,
        VISIBLE,
      );

      expect(cache.allDescendantsOf).not.toHaveBeenCalled();
      expect(queryCalls(individualsOfKindsQuery)[0][1][0]).toBeNull();
    });

    it("leaves out the individuals of excluded kinds (#1122)", async () => {
      cache.allDescendantsOf.mockImplementation(async (uid: Uid) =>
        uid === "100" ? ["200", "300"] : [],
      );

      await service.searchGeneral(
        "",
        undefined,
        1,
        10,
        { type: "individuals-of", uid: "100", exclude: ["300"] },
        false,
        VISIBLE,
      );

      expect(queryCalls(individualsOfKindsQuery)[0][1][0]).toEqual([
        "100",
        "200",
      ]);
    });

    it('builds a cone for "anything" once kinds are excluded', async () => {
      cache.allDescendantsOf.mockImplementation(async (uid: Uid) =>
        uid === "730000" ? ["100", "200"] : [],
      );

      await service.searchGeneral(
        "",
        undefined,
        1,
        10,
        { type: "individuals-of", uid: "730000", exclude: ["200"] },
        false,
        VISIBLE,
      );

      expect(queryCalls(individualsOfKindsQuery)[0][1][0]).toEqual([
        "730000",
        "100",
      ]);
    });

    it("lists nothing when exclude leaves no kind", async () => {
      const result = await service.searchGeneral(
        "",
        undefined,
        1,
        10,
        { type: "individuals-of", uid: "100", exclude: ["100"] },
        false,
        VISIBLE,
      );

      expect(result).toEqual({ facts: [], totalCount: 0 });
      expect(graph.execQuery).not.toHaveBeenCalled();
    });

    it("passes an empty term through, so the picker can browse", async () => {
      await service.searchGeneral(
        "",
        undefined,
        1,
        10,
        { type: "individuals-of", uid: "100" },
        false,
        VISIBLE,
      );

      expect(queryCalls(individualsOfKindsQuery)[0][1][1]).toBe("");
    });

    it.each([
      ["empty", []],
      ["absent", undefined],
    ])(
      "lists nothing and queries nothing with an %s scope",
      async (_label, scope) => {
        const result = await service.searchGeneral(
          "bob",
          undefined,
          1,
          10,
          { type: "individuals-of", uid: "100" },
          false,
          scope,
        );

        expect(result).toEqual({ facts: [], totalCount: 0 });
        expect(graph.execQuery).not.toHaveBeenCalled();
      },
    );
  });

  describe("constraint (kinds)", () => {
    it("lists the kind itself and its subtypes", async () => {
      cache.allDescendantsOf.mockResolvedValue(["200", "300"]);

      await service.searchGeneral(
        "car",
        undefined,
        1,
        10,
        { type: "constraint", uid: "100" },
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][0]).toBe(textSearchQuery);
      expect(graph.execQuery.mock.calls[0][1][4]).toEqual([
        "100",
        "200",
        "300",
      ]);
    });

    it("restricts a kind without subtypes to itself, not to nothing", async () => {
      await service.searchGeneral(
        "car",
        undefined,
        1,
        10,
        { type: "constraint", uid: "100" },
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][1][4]).toEqual(["100"]);
    });

    it("leaves out each excluded kind and its subtypes (#1122)", async () => {
      const cones: Record<Uid, Uid[]> = {
        100: ["200", "300", "400", "500"],
        300: ["400"],
        500: [],
      };
      cache.allDescendantsOf.mockImplementation(
        async (uid: Uid) => cones[uid] ?? [],
      );

      await service.searchGeneral(
        "car",
        undefined,
        1,
        10,
        { type: "constraint", uid: "100", exclude: ["300", "500"] },
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][1][4]).toEqual(["100", "200"]);
    });

    it("leaves out values on request, every qualification relation (#1123)", async () => {
      cache.allDescendantsOf.mockImplementation(
        async (uid: Uid) => ({ ...FAMILIES, 100: ["200"] })[uid] ?? [],
      );

      await service.searchGeneral(
        "iso",
        undefined,
        1,
        10,
        { type: "constraint", uid: "100", withoutValues: true },
        false,
        VISIBLE,
      );

      const [, params] = graph.execQuery.mock.calls[0];
      expect(params[0]).toEqual([
        "1146",
        "5277",
        "1225",
        "5020",
        "1980",
        "1981",
        "1982",
        "5523",
      ]);
      expect(params[4]).toEqual(["100", "200"]);
    });

    it("lists values without the request", async () => {
      cache.allDescendantsOf.mockImplementation(
        async (uid: Uid) => FAMILIES[uid] ?? [],
      );

      await service.searchGeneral(
        "iso",
        undefined,
        1,
        10,
        { type: "constraint", uid: "100" },
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][1][0]).toEqual(ALL_NAMES);
    });

    it("lists nothing when exclude leaves no kind, never everything", async () => {
      const result = await service.searchGeneral(
        "car",
        undefined,
        1,
        10,
        { type: "constraint", uid: "100", exclude: ["100"] },
        false,
        VISIBLE,
      );

      expect(result).toEqual({ facts: [], totalCount: 0 });
      expect(graph.execQuery).not.toHaveBeenCalled();
    });

    it("stays unrestricted without a filter", async () => {
      await service.searchGeneral(
        "car",
        undefined,
        1,
        10,
        null,
        false,
        VISIBLE,
      );

      expect(cache.allDescendantsOf.mock.calls.map(([uid]) => uid)).toEqual([
        "1146",
        "1225",
        "1980",
      ]);
      expect(graph.execQuery.mock.calls[0][1][4]).toEqual([]);
    });
  });

  // #959: every name a thing has, each naming family with its subtypes.
  describe("names searched", () => {
    beforeEach(() => {
      cache.allDescendantsOf.mockImplementation(
        async (uid: Uid) => FAMILIES[uid] ?? [],
      );
    });

    it("reads kinds, individuals and every kind of name, with subtypes", async () => {
      await service.searchGeneral(
        "car",
        undefined,
        1,
        10,
        null,
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][0]).toBe(textSearchQuery);
      expect(graph.execQuery.mock.calls[0][1][0]).toEqual(ALL_NAMES);
    });

    it("picks up a new kind of name from the taxonomy, no code change", async () => {
      cache.allDescendantsOf.mockImplementation(async (uid: Uid) =>
        uid === "1980" ? [...FAMILIES["1980"], "5350"] : FAMILIES[uid] ?? [],
      );

      await service.searchGeneral(
        "car",
        undefined,
        1,
        10,
        null,
        false,
        VISIBLE,
      );

      expect(graph.execQuery.mock.calls[0][1][0]).toContain("5350");
    });

    it("reads a symbol from the right-hand name, the way the library stores it", () => {
      for (const query of [textSearchQuery, countTextSearchQuery]) {
        expect(query).toContain(nameTextOf("f"));
      }
      expect(nameTextOf("f")).toBe(
        "(CASE WHEN f.rel_type_uid = '5523' AND f.rel_type_name = 'is symbolised by' THEN f.rh_object_name ELSE f.lh_object_name END)",
      );
    });
  });

  it("sends an empty or missing scope as null to every plain search and its count, in the order the SQL numbers them", async () => {
    const parametersOf = async (run: () => Promise<unknown>) => {
      graph.execQuery.mockClear();
      await run();
      return graph.execQuery.mock.calls;
    };
    const text = (relTypes: Uid[], exact = false) => [
      [textSearchQuery, [relTypes, exact, "car", "7", [], 20, 10, null]],
      [countTextSearchQuery, [relTypes, exact, "car", "7", [], null]],
    ];
    const uid = (relTypes: Uid[]) => [
      [uidSearchQuery, [relTypes, "9", "7", 20, 10, null]],
      [countUIDSearchQuery, [relTypes, "9", "7", null]],
    ];

    for (const scope of [[], undefined]) {
      expect(
        await parametersOf(() =>
          service.searchGeneral("car", "7", 3, 10, null, true, scope),
        ),
      ).toEqual(text(["1146", "1225", "1980"], true));
      expect(
        await parametersOf(() =>
          service.searchIndividuals("car", "7", 3, 10, scope),
        ),
      ).toEqual(text(["1225"]));
      expect(
        await parametersOf(() => service.searchKinds("car", "7", 3, 10, scope)),
      ).toEqual(text(["1146", "1981"]));
      expect(
        await parametersOf(() =>
          service.searchGeneralByUID("9", "7", 3, 10, scope),
        ),
      ).toEqual(uid(["1146", "1726", "1981", "1225"]));
      expect(
        await parametersOf(() =>
          service.searchIndividualsByUID("9", "7", 3, 10, scope),
        ),
      ).toEqual(uid(["1225"]));
      expect(
        await parametersOf(() =>
          service.searchKindsByUID("9", "7", 3, 10, scope),
        ),
      ).toEqual(uid(["1146", "1981"]));
    }
  });

  it.each([
    ["an unknown type", { type: "subtypes", uid: "100" }],
    // A UID is text (#26): a number is refused, never converted.
    ["a number uid", { type: "constraint", uid: 100 }],
    ["a name for a uid", { type: "constraint", uid: "car" }],
    ["a missing uid", { type: "individuals-of" }],
    ["a bare string", "constraint"],
    ["a number in exclude", { type: "constraint", uid: "100", exclude: [200] }],
    [
      "a string withoutValues",
      { type: "constraint", uid: "100", withoutValues: "yes" },
    ],
  ])("refuses %s before any lookup", async (_label, filter) => {
    await expect(
      service.searchGeneral("car", undefined, 1, 10, filter, false, VISIBLE),
    ).rejects.toThrow("Invalid search filter");
    expect(cache.allDescendantsOf).not.toHaveBeenCalled();
    expect(graph.execQuery).not.toHaveBeenCalled();
  });
});
