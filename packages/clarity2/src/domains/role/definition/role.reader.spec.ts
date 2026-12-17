import { RoleReader, playersFrom, requiredBy } from "./role.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { Uid } from "@relica/types";

const PARTICIPANT = "640118";
const INVOLVED = "4546";

const row = (
  factUid: Uid,
  lh: [Uid, string],
  rel: [Uid, string],
  rh: [Uid, string],
) => ({
  fact_uid: factUid,
  lh_object_uid: lh[0],
  lh_object_name: lh[1],
  rel_type_uid: rel[0],
  rel_type_name: rel[1],
  rh_object_uid: rh[0],
  rh_object_name: rh[1],
});

// Gellish 2020 rows (#16): participant has no grant of its own; "involved"
// grants it to "individual object" (5343, stored role first; Archivist's
// walk answers it player first); 5644 requires it as role 2 (5945).
const participantFacts = [
  row(
    "1026358",
    ["5644", "involvement as participant"],
    ["5945", "has by definition as second role a"],
    [PARTICIPANT, "participant"],
  ),
];
const involvedFacts = [
  row(
    "1006330",
    ["730067", "individual object"],
    ["5343", "is by definition a role of a"],
    [INVOLVED, "involved"],
  ),
];
const relatorFacts = [
  row(
    "1006236",
    ["730000", "anything"],
    ["5343", "is by definition a role of a"],
    ["4729", "relator"],
  ),
];

describe("playersFrom (#1232, #1246)", () => {
  it("names each player and the level that grants it", () => {
    expect(playersFrom(PARTICIPANT, involvedFacts)).toEqual([
      {
        uid: "730067",
        name: "individual object",
        grantedBy: { uid: INVOLVED, name: "involved" },
        own: false,
        factUid: "1006330",
      },
    ]);
  });

  it("calls the role's own grants its own", () => {
    const [grant] = playersFrom(INVOLVED, involvedFacts);
    expect(grant.own).toBe(true);
  });

  it("lists a player once, by name", () => {
    const twice = [...relatorFacts, { ...relatorFacts[0], fact_uid: "2" }];
    expect(
      playersFrom("4729", [...involvedFacts, ...twice]).map((p) => p.name),
    ).toEqual(["anything", "individual object"]);
  });

  it("gives none when nothing grants it", () => {
    expect(playersFrom("1", [])).toEqual([]);
  });
});

describe("requiredBy (#1232)", () => {
  it("lists the relations that require the role, with which place", () => {
    expect(requiredBy(PARTICIPANT, participantFacts)).toEqual([
      {
        relation: { uid: "5945", name: "has by definition as second role a" },
        thing: { uid: "5644", name: "involvement as participant" },
        factUid: "1026358",
      },
    ]);
  });
});

describe("RoleReader.retrieveKindOfRoleModel (#1232)", () => {
  it("takes its players from Archivist's walk, with the caller's scope", async () => {
    const archivist = {
      getPossibleRolePlayers: jest.fn().mockResolvedValue(involvedFacts),
      getAllRelatedFacts: jest.fn(async (uid: Uid) =>
        uid === PARTICIPANT ? participantFacts : [],
      ),
      getConeUids: jest.fn(
        async (uid: Uid) => new Set([uid, "5817", "5847", "5849"]),
      ),
    };
    const reader = new RoleReader(
      archivist as unknown as ArchivistService,
      {
        retrieveKindOfEntityModel: jest.fn().mockResolvedValue({
          uid: PARTICIPANT,
          name: "participant",
          nature: "kind",
          category: "anything",
          definitions: [],
          supertypes: [{ uid: INVOLVED, name: "kind involved" }],
        }),
      } as unknown as EntityBaseService,
    );

    const model = await reader.retrieveKindOfRoleModel(PARTICIPANT, ["1"]);
    expectReadModel(model);

    expect(archivist.getPossibleRolePlayers).toHaveBeenCalledWith(PARTICIPANT, [
      "1",
    ]);
    expect(archivist.getAllRelatedFacts).toHaveBeenCalledTimes(1);
    expect(model.category).toBe("role");
    expect(model.possible_players).toMatchObject([
      { uid: "730067", grantedBy: { uid: INVOLVED } },
    ]);
    expect(model.required_by).toHaveLength(1);
    expect(model).not.toHaveProperty("by_definition_role_of");
    expect(archivist.getConeUids).toHaveBeenCalledWith("5343", ["1"]);
  });
});
