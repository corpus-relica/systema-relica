import { GellishBaseService } from "../gellish-base.service";
import { Uid } from "@relica/types";

/**
 * The one role-player walk (#1246): validation (internal, unscoped) and the
 * details panel (scoped) read the same lineage and stop at the first level
 * with a grant. The rows are dev's.
 */
describe("getPossibleRolePlayers (#1246)", () => {
  // The cached lineages (nearest first, the role itself first).
  const LINEAGES: Record<Uid, Uid[]> = {
    640118: [
      "640118",
      "4546",
      "4821",
      "4824",
      "160170",
      "790229",
      "730067",
      "4990",
      "730000",
    ],
    4729: ["4729", "160170", "790229", "730067", "4990", "730000"],
  };
  const LIBRARY = "1045";
  const PRIVATE = "1000000000";

  // dev's grants on these chains, plus one private grant on participant.
  const GRANTS = [
    {
      fact_uid: "1006236",
      lh_object_uid: "730000",
      lh_object_name: "anything",
      rh_object_uid: "4729",
      rh_object_name: "relator",
      collection_uid: LIBRARY,
    },
    {
      fact_uid: "1007422",
      lh_object_uid: "730000",
      lh_object_name: "anything",
      rh_object_uid: "4824",
      rh_object_name: "related",
      collection_uid: LIBRARY,
    },
    {
      fact_uid: "1006330",
      lh_object_uid: "730067",
      lh_object_name: "individual object",
      rh_object_uid: "4546",
      rh_object_name: "involved",
      collection_uid: LIBRARY,
    },
    {
      fact_uid: "2000009001",
      lh_object_uid: "730044",
      lh_object_name: "physical object",
      rh_object_uid: "640118",
      rh_object_name: "participant",
      collection_uid: PRIVATE,
    },
  ].map((g) => ({ ...g, rel_type_uid: "4714" }));

  let service: GellishBaseService;
  let execQuery: jest.Mock;

  beforeEach(() => {
    // Answers the walk's one query as Postgres would.
    execQuery = jest.fn(async (_sql: string, [levels, scope]: any[]) =>
      GRANTS.filter(
        (g) =>
          levels.includes(g.rh_object_uid) &&
          (scope === null || scope.includes(g.collection_uid)),
      ),
    );
    const cacheService = {
      lineageOf: jest.fn(async (uid: Uid) => LINEAGES[uid] ?? []),
    };
    service = new GellishBaseService({ execQuery } as any, cacheService as any);
  });

  const players = (rows: any[]) =>
    rows.map((r) => [r.lh_object_uid, r.rh_object_uid]);

  it("participant: validation sees every grant, so its own private one wins", async () => {
    const rows = await service._getPossibleRolePlayersInternal("640118");
    expect(players(rows)).toEqual([["730044", "640118"]]);
  });

  it("participant, scoped to the library: the private grant is left out, so 'involved' grants it", async () => {
    const rows = await service.getPossibleRolePlayers("640118", [LIBRARY]);
    expect(players(rows)).toEqual([["730067", "4546"]]);
    expect(rows[0].rh_object_name).toBe("involved");
  });

  it("relator: anything, through the root grant on relator itself", async () => {
    expect(
      players(await service._getPossibleRolePlayersInternal("4729")),
    ).toEqual([["730000", "4729"]]);
    expect(
      players(await service.getPossibleRolePlayers("4729", [LIBRARY])),
    ).toEqual([["730000", "4729"]]);
  });

  it("reads all levels in one query", async () => {
    await service.getPossibleRolePlayers("640118", [LIBRARY]);
    expect(execQuery).toHaveBeenCalledTimes(1);
    expect(execQuery.mock.calls[0][1]).toEqual([LINEAGES["640118"], [LIBRARY]]);
  });

  it("an empty scope reads nothing", async () => {
    expect(await service.getPossibleRolePlayers("640118", [])).toEqual([]);
    expect(execQuery).not.toHaveBeenCalled();
  });

  it("the top of the chain counts too", async () => {
    GRANTS.push({
      fact_uid: "9",
      lh_object_uid: "730044",
      lh_object_name: "physical object",
      rh_object_uid: "730000",
      rh_object_name: "anything",
      collection_uid: LIBRARY,
      rel_type_uid: "4714",
    });
    try {
      expect(
        players(await service._getPossibleRolePlayersInternal("4729")),
      ).toEqual([["730000", "4729"]]);
      LINEAGES["1"] = ["1", "730000"];
      expect(
        players(await service._getPossibleRolePlayersInternal("1")),
      ).toEqual([["730044", "730000"]]);
    } finally {
      GRANTS.pop();
      delete LINEAGES["1"];
    }
  });
});
