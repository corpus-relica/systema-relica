import {
  RoleReader,
  byDefinitionRoleOf,
  possiblePlayers,
  requiredBy,
} from "./role.reader";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";

const PARTICIPANT = 640118;
const INVOLVED = 4546;

const row = (
  factUid: number,
  lh: [number, string],
  rel: [number, string],
  rh: [number, string],
) => ({
  fact_uid: factUid,
  lh_object_uid: lh[0],
  lh_object_name: lh[1],
  rel_type_uid: rel[0],
  rel_type_name: rel[1],
  rh_object_uid: rh[0],
  rh_object_name: rh[1],
});

// Dev's rows: participant has no grant of its own; "involved" grants it to
// "individual object" (fact 1006330); 5644 requires it as role 2.
const participantFacts = [
  row(
    1026358,
    [5644, "involvement as participant"],
    [4733, "requires a role-2 as a"],
    [PARTICIPANT, "participant"],
  ),
];
const involvedFacts = [
  row(
    1006330,
    [730067, "individual object"],
    [4714, "can be a role of a"],
    [INVOLVED, "involved"],
  ),
];
const relatorFacts = [
  row(
    1006236,
    [730000, "anything"],
    [4714, "can be a role of a"],
    [4729, "relator"],
  ),
];

describe("possiblePlayers (#1232)", () => {
  it("takes the nearest level of the role's chain that grants any", () => {
    expect(
      possiblePlayers(
        PARTICIPANT,
        [PARTICIPANT, INVOLVED, 4729],
        [participantFacts, involvedFacts, relatorFacts],
      ),
    ).toEqual([
      {
        uid: 730067,
        name: "individual object",
        grantedBy: { uid: INVOLVED, name: "involved" },
        own: false,
        factUid: 1006330,
      },
    ]);
  });

  it("calls the role's own grants its own", () => {
    const [grant] = possiblePlayers(INVOLVED, [INVOLVED], [involvedFacts]);
    expect(grant.own).toBe(true);
  });

  it("falls back to the root's grant on relator when nothing nearer grants", () => {
    expect(
      possiblePlayers(PARTICIPANT, [PARTICIPANT, 4729], [[], relatorFacts]),
    ).toMatchObject([{ uid: 730000, grantedBy: { uid: 4729 } }]);
  });

  it("gives none when no level grants any", () => {
    expect(possiblePlayers(1, [1, 2], [[], []])).toEqual([]);
  });
});

describe("requiredBy and byDefinitionRoleOf (#1232)", () => {
  it("lists the relations that require the role, with which place", () => {
    expect(requiredBy(PARTICIPANT, participantFacts)).toEqual([
      {
        relation: { uid: 4733, name: "requires a role-2 as a" },
        thing: { uid: 5644, name: "involvement as participant" },
        factUid: 1026358,
      },
    ]);
  });

  it("reads 5343 by its phrase: the library's role first, Relica's player first", () => {
    const facts = [
      row(
        1,
        [990001, "line width"],
        [5343, "is by definition a role of a"],
        [990002, "width"],
      ),
      row(
        2,
        [990003, "colour"],
        [5343, "can by definition have a role as a"],
        [990001, "line width"],
      ),
    ];
    expect(byDefinitionRoleOf(990001, facts)).toEqual([
      { uid: 990002, name: "width" },
      { uid: 990003, name: "colour" },
    ]);
  });
});

describe("RoleReader.retrieveKindOfRoleModel (#1232)", () => {
  it("reads each level of the role's chain and builds the model", async () => {
    const archivist = {
      getAncestors: jest.fn().mockResolvedValue([INVOLVED, 4729, 160170]),
      getAllRelatedFacts: jest.fn(async (uid: number) =>
        uid === PARTICIPANT
          ? participantFacts
          : uid === INVOLVED
            ? involvedFacts
            : uid === 4729
              ? relatorFacts
              : [],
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
          supertypes: [INVOLVED],
        }),
      } as unknown as EntityBaseService,
    );

    const model = await reader.retrieveKindOfRoleModel(PARTICIPANT, [1]);

    expect(model.category).toBe("role");
    expect(model.possible_players).toMatchObject([
      { uid: 730067, grantedBy: { uid: INVOLVED } },
    ]);
    expect(model.required_by).toHaveLength(1);
    expect(model.by_definition_role_of).toEqual([]);
  });
});
