import { GellishBaseService } from "../gellish-base.service";
import { relationWordingQuery } from "../../fact/fact-names";
import { publicCollectionsQuery } from "../../fact/public-collections";
import { Uid } from "@relica/types";

describe("getPossibleRolePlayers (#1246, #16)", () => {
  const LINEAGES: Record<Uid, Uid[]> = {
    "640118": ["640118", "4546", "5955", "160170", "730000"],
    "5954": ["5954", "160170", "730000"],
    "551564": ["551564", "160170", "730000"],
    "730044": ["730044", "730000"],
  };
  const LIBRARY = "1045";
  const PRIVATE = "1000000000";

  const grant = (
    fact_uid: Uid,
    lh: [Uid, string],
    rel: Uid,
    rel_type_name: string,
    rh: [Uid, string],
    collection_uid: Uid | null,
  ) => ({
    fact_uid,
    lh_object_uid: lh[0],
    lh_object_name: lh[1],
    rel_type_uid: rel,
    rel_type_name,
    rh_object_uid: rh[0],
    rh_object_name: rh[1],
    collection_uid,
  });

  const LIBRARY_PHRASE = "is by definition a role of a";
  const RELICA_PHRASE = "can by definition possibly play a role as a";

  const GRANTS = [
    grant(
      "1027931",
      ["5954", "first role in a relation"],
      "5343",
      LIBRARY_PHRASE,
      ["730000", "anything"],
      LIBRARY,
    ),
    grant(
      "1027932",
      ["5955", "second role in a relation"],
      "5343",
      LIBRARY_PHRASE,
      ["730000", "anything"],
      LIBRARY,
    ),
    grant(
      "1006330",
      ["4546", "involved"],
      "5343",
      LIBRARY_PHRASE,
      ["730067", "individual object"],
      LIBRARY,
    ),
    grant(
      "1500001",
      ["551564", "intrinsic aspect role"],
      "5817",
      "is by definition an intrinsic",
      ["730044", "physical object"],
      LIBRARY,
    ),
    grant(
      "2000009001",
      ["730044", "physical object"],
      "5343",
      RELICA_PHRASE,
      ["640118", "participant"],
      PRIVATE,
    ),
  ];

  const WORDINGS = [
    ["5343", "1146", "by definition being a role of an individual thing"],
    ["5343", "1986", LIBRARY_PHRASE],
    ["5343", "1986", "is by definition played by a"],
    ["5817", "1146", "by definition being an intrinsic aspect of a"],
    ["5817", "1986", "is by definition an intrinsic"],
  ].map(([uid, rel_type_uid, name]) => ({
    uid,
    rel_type_uid,
    name,
    collection_uid: LIBRARY,
  }));

  let service: GellishBaseService;
  let execQuery: jest.Mock;
  const grantQueries = () =>
    execQuery.mock.calls.filter(
      ([sql]) => sql !== relationWordingQuery && sql !== publicCollectionsQuery,
    );

  beforeEach(() => {
    execQuery = jest.fn(async (sql: string, params: any[]) => {
      if (sql === relationWordingQuery) {
        return WORDINGS.filter((w) => params[0].includes(w.uid));
      }
      if (sql === publicCollectionsQuery) return [{ uid: LIBRARY }];
      const [levels, scopeOrRelations, maybeRelations] = params;
      const scope = maybeRelations ? scopeOrRelations : null;
      const relations: Uid[] = maybeRelations ?? scopeOrRelations;
      return GRANTS.filter(
        (g) =>
          relations.includes(g.rel_type_uid) &&
          (levels.includes(g.rh_object_uid) ||
            levels.includes(g.lh_object_uid)) &&
          (scope === null ||
            g.collection_uid === null ||
            scope.includes(g.collection_uid)),
      );
    });
    const cacheService = {
      lineageOf: jest.fn(async (uid: Uid) => LINEAGES[uid] ?? []),
      allDescendantsOf: jest.fn(async (uid: Uid) =>
        uid === "5343" ? ["5817", "5847", "5849"] : [],
      ),
    };
    service = new GellishBaseService({ execQuery } as any, cacheService as any);
  });

  const players = (rows: any[]) =>
    rows.map((r) => [r.lh_object_uid, r.rh_object_uid]);

  it("participant: validation sees every grant, so its own private one wins", async () => {
    const rows = await service._getPossibleRolePlayersInternal("640118");
    expect(players(rows)).toEqual([["730044", "640118"]]);
    expect(rows[0].fact_uid).toBe("2000009001");
  });

  it("participant, scoped to the library: the library's role-first grant on 'involved' is read player first", async () => {
    const rows = await service.getPossibleRolePlayers("640118", [LIBRARY]);
    expect(players(rows)).toEqual([["730067", "4546"]]);
    expect(rows[0]).toMatchObject({
      fact_uid: "1006330",
      lh_object_name: "individual object",
      rh_object_name: "involved",
      rel_type_uid: "5343",
    });
  });

  it("first role in a relation: anything, though 730000 is also one of its levels", async () => {
    expect(
      players(await service._getPossibleRolePlayersInternal("5954")),
    ).toEqual([["730000", "5954"]]);
  });

  it("a subtype of 5343 grants too, read by its own phrase", async () => {
    expect(
      players(await service._getPossibleRolePlayersInternal("551564")),
    ).toEqual([["730044", "551564"]]);
  });

  it("reads all levels and every grant relation in one query", async () => {
    await service.getPossibleRolePlayers("640118", [LIBRARY]);
    expect(grantQueries()).toHaveLength(1);
    expect(grantQueries()[0][1]).toEqual([
      LINEAGES["640118"],
      [LIBRARY],
      ["5343", "5817", "5847", "5849"],
    ]);
  });

  it("an empty scope reads nothing", async () => {
    expect(await service.getPossibleRolePlayers("640118", [])).toEqual([]);
    expect(execQuery).not.toHaveBeenCalled();
  });

  it("the roles a kind can play: every grant naming it or a supertype as player", async () => {
    const rows = await service.getPossibleRoles("730044");
    expect(players(rows)).toEqual([
      ["730044", "551564"],
      ["730044", "640118"],
    ]);
  });
});
