import { Test, TestingModule } from "@nestjs/testing";
import { PhysicalObjectReader } from "./physical-object.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { devReadings } from "../../../foundation/core/entity/__tests__/dev-readings";
import { Uid } from "@relica/types";

const CAN_HAVE_ROLE = "5343"; // a role grant (Gellish 2020, #16)
const INTRINSIC_ASPECT = "5738";
const QUALITATIVE_ASPECT = "2070";
const QUALIFIED_BY_DEFINITION = "5283";

/** A core-sample row: `grantor > rel > granted` (5343 unless given). */
const grant = (
  factUid: Uid,
  grantor: [Uid, string],
  granted: [Uid, string],
  rel = CAN_HAVE_ROLE,
) => ({
  fact_uid: factUid,
  lh_object_uid: grantor[0],
  lh_object_name: grantor[1],
  rel_type_uid: rel,
  rel_type_name: "",
  rh_object_uid: granted[0],
  rh_object_name: granted[1],
});

/** The same grant stored the library's way: `granted > 1986 phrase > grantor`. */
const grantBackward = (
  factUid: Uid,
  grantor: [Uid, string],
  granted: [Uid, string],
  rel: Uid,
  phrase: string,
) => ({
  fact_uid: factUid,
  lh_object_uid: granted[0],
  lh_object_name: granted[1],
  rel_type_uid: rel,
  rel_type_name: phrase,
  rh_object_uid: grantor[0],
  rh_object_name: grantor[1],
});

describe("PhysicalObjectReader (#1201)", () => {
  let reader: PhysicalObjectReader;
  let archivistService: {
    getCoreSample: jest.Mock;
    getAncestors: jest.Mock;
    getRelatedFacts: jest.Mock;
    getAllRelatedFacts: jest.Mock;
  } & ReturnType<typeof devReadings>;

  beforeEach(async () => {
    archivistService = {
      getCoreSample: jest.fn().mockResolvedValue([]),
      // car's supertypes, nearest first (abridged)
      getAncestors: jest
        .fn()
        .mockResolvedValue(["670021", "160177", "730044", "730067", "730000"]),
      getRelatedFacts: jest.fn().mockResolvedValue([]),
      getAllRelatedFacts: jest.fn().mockResolvedValue([]),
      // Which role each end plays, from dev's phrases (#1251).
      ...devReadings(),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PhysicalObjectReader,
        {
          provide: EntityBaseService,
          useValue: {
            retrieveKindOfEntityModel: jest.fn().mockResolvedValue({
              uid: "670024",
              name: "car",
              nature: "kind",
              category: "anything",
              definitions: [],
              supertypes: [{ uid: "670021", name: "kind 670021" }],
            }),
          },
        },
        { provide: ArchivistService, useValue: archivistService },
      ],
    }).compile();
    reader = module.get(PhysicalObjectReader);
  });

  const sampleRoles = (facts: any[]) =>
    archivistService.getCoreSample.mockImplementation(async (_uid, rel) =>
      rel === CAN_HAVE_ROLE ? facts : [],
    );

  it("names each role and the kind that grants it, the kind's own first", async () => {
    // The core sample lists the highest supertype first, the kind's own last.
    sampleRoles([
      grant("1", ["730000", "anything"], ["4729", "relator"]),
      grant("2", ["730044", "physical object"], ["4291", "connected"]),
      grant("3", ["730044", "physical object"], ["4293", "assembled whole"]),
      grant("4", ["670024", "car"], ["99", "parked"]),
    ]);

    const model = await reader.retrieveKindOfPhysicalObjectModel("670024", [
      "1",
    ]);
    expectReadModel(model);

    expect(model.possible_kinds_of_roles).toEqual([
      {
        uid: "99",
        name: "parked",
        grantedBy: { uid: "670024", name: "car" },
        own: true,
        factUid: "4",
      },
      {
        uid: "4293",
        name: "assembled whole",
        grantedBy: { uid: "730044", name: "physical object" },
        own: false,
        factUid: "3",
      },
      {
        uid: "4291",
        name: "connected",
        grantedBy: { uid: "730044", name: "physical object" },
        own: false,
        factUid: "2",
      },
      {
        uid: "4729",
        name: "relator",
        grantedBy: { uid: "730000", name: "anything" },
        own: false,
        factUid: "1",
      },
    ]);
  });

  it("leaves out a fact in which the kind is the role, not the player (#1251)", async () => {
    // coal > "can have a role as a" > fuel (fact 2000017754), sampled for
    // the kind of physical object fuel: coal is the player, fuel the role.
    archivistService.getAncestors.mockResolvedValue(["730044", "730000"]);
    sampleRoles([
      {
        ...grant("2000017754", ["1900975805", "coal"], ["1900975806", "fuel"]),
        rel_type_name: "can have a role as a",
      },
      grant("2", ["730044", "physical object"], ["4291", "connected"]),
    ]);

    const model = await reader.retrieveKindOfPhysicalObjectModel("1900975806", [
      "1",
    ]);

    expect(model.possible_kinds_of_roles.map((r: any) => r.uid)).toEqual([
      "4291",
    ]);
  });

  it("reads the roles in the caller's collections", async () => {
    await reader.retrieveKindOfPhysicalObjectModel("670024", ["1", "2"]);

    expect(archivistService.getCoreSample).toHaveBeenCalledWith(
      "670024",
      CAN_HAVE_ROLE,
      ["1", "2"],
    );
  });

  it("answers no roles when the sample has none", async () => {
    const model = await reader.retrieveKindOfPhysicalObjectModel("670024", [
      "1",
    ]);
    expectReadModel(model);

    expect(model.possible_kinds_of_roles).toEqual([]);
  });

  describe("defining aspects", () => {
    const sampleAspects = (byRel: Record<Uid, any[]>) =>
      archivistService.getCoreSample.mockImplementation(
        async (_uid, rel) => byRel[rel] ?? [],
      );

    it("gives each defining aspect its value, the kind's own first", async () => {
      sampleAspects({
        [INTRINSIC_ASPECT]: [
          grant(
            "11",
            ["730044", "physical object"],
            ["501", "mass of a thing"],
            INTRINSIC_ASPECT,
          ),
          grant(
            "12",
            ["670024", "car"],
            ["502", "colour of a red car"],
            INTRINSIC_ASPECT,
          ),
        ],
      });
      archivistService.getAllRelatedFacts.mockImplementation(async (uid) =>
        uid === "502"
          ? [
              {
                fact_uid: "40",
                lh_object_uid: "502",
                lh_object_name: "colour of a red car",
                rel_type_uid: QUALIFIED_BY_DEFINITION,
                rel_type_name: "is by definition qualified as",
                rh_object_uid: "910",
                rh_object_name: "red",
              },
            ]
          : [],
      );

      const model = await reader.retrieveKindOfPhysicalObjectModel("670024", [
        "1",
      ]);
      expectReadModel(model);

      expect(model.definitive_kinds_of_aspects).toEqual([
        {
          uid: "502",
          name: "colour of a red car",
          grantedBy: { uid: "670024", name: "car" },
          own: true,
          factUid: "12",
          value: { uid: "910", name: "red" },
        },
        {
          uid: "501",
          name: "mass of a thing",
          grantedBy: { uid: "730044", name: "physical object" },
          own: false,
          factUid: "11",
          value: null,
        },
      ]);
      expect(archivistService.getAllRelatedFacts).toHaveBeenCalledWith("502", [
        "1",
      ]);
    });

    it("reads a defining aspect the library stores aspect first (#1251)", async () => {
      // system architecture > "is by definition an intrinsic aspect of a" >
      // system (fact 1972071), sampled for a subtype of system.
      archivistService.getAncestors.mockResolvedValue([
        "730014",
        "730044",
        "730000",
      ]);
      sampleAspects({
        [INTRINSIC_ASPECT]: [
          grantBackward(
            "1972071",
            ["730014", "system"],
            ["490300", "system architecture"],
            INTRINSIC_ASPECT,
            "is by definition an intrinsic aspect of a",
          ),
        ],
      });

      const model = await reader.retrieveKindOfPhysicalObjectModel("370641", [
        "1",
      ]);
      expectReadModel(model);

      expect(model.definitive_kinds_of_aspects).toEqual([
        {
          uid: "490300",
          name: "system architecture",
          grantedBy: { uid: "730014", name: "system" },
          own: false,
          factUid: "1972071",
          value: null,
        },
      ]);
    });

    it("orders aspects from different relations by their grantor", async () => {
      sampleAspects({
        [QUALITATIVE_ASPECT]: [
          grant("21", ["670024", "car"], ["601", "b"], QUALITATIVE_ASPECT),
        ],
        [INTRINSIC_ASPECT]: [
          grant(
            "22",
            ["730067", "individual object"],
            ["602", "a"],
            INTRINSIC_ASPECT,
          ),
          grant("23", ["160177", "material"], ["603", "c"], INTRINSIC_ASPECT),
        ],
      });

      const model = await reader.retrieveKindOfPhysicalObjectModel("670024", [
        "1",
      ]);
      expectReadModel(model);

      expect(
        model.definitive_kinds_of_aspects.map((a: any) => a.grantedBy.uid),
      ).toEqual(["670024", "160177", "730067"]);
    });

    it("answers no defining aspects when the kind has none", async () => {
      const model = await reader.retrieveKindOfPhysicalObjectModel("670024", [
        "1",
      ]);
      expectReadModel(model);

      expect(model.definitive_kinds_of_aspects).toEqual([]);
      expect(archivistService.getRelatedFacts).not.toHaveBeenCalled();
    });
  });
});
