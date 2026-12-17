import { Test, TestingModule } from "@nestjs/testing";
import { InformationIndividualReader } from "./information-individual.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { devReadings } from "../../../foundation/core/entity/__tests__/dev-readings";
import { Uid } from "@relica/types";

const WORK_UID = "490211";
const VC = ["1"];

describe("InformationIndividualReader", () => {
  let reader: InformationIndividualReader;
  let entityModelService: { retrieveIndividualEntityModel: jest.Mock };
  let individualBaseService: {
    listIndividualsOfKind: jest.Mock;
    isIndividual: jest.Mock;
    retrieveIndividualKind: jest.Mock;
  };
  let archivistService: {
    getRelatedFacts: jest.Mock;
    getAllRelatedFacts: jest.Mock;
    getSupertypes: jest.Mock;
    getConeUids: jest.Mock;
  };

  const baseModel = {
    uid: WORK_UID,
    name: "TheTuesday minutes",
    nature: "individual" as const,
    category: "anything" as const,
    classifiers: [{ uid: "970100", name: "kind 970100" }],
  };

  // Configure the fact graph the mocked ArchivistService serves: each
  // entity's own status, entity > 1727 > aspect, from getAllRelatedFacts.
  function stubGraph(opts: { statusByUid?: Record<Uid, Uid> }) {
    const { statusByUid = {} } = opts;
    archivistService.getAllRelatedFacts.mockImplementation(async (uid: Uid) =>
      statusByUid[uid] !== undefined
        ? [
            {
              fact_uid: `2${uid}`, // one fact per thing, as text (#31)
              lh_object_uid: uid,
              rel_type_uid: "1727",
              rel_type_name: "has aspect",
              rh_object_uid: statusByUid[uid],
              rh_object_name: `status of ${uid}`,
            },
          ]
        : [],
    );
  }

  beforeEach(async () => {
    entityModelService = {
      retrieveIndividualEntityModel: jest.fn().mockResolvedValue(baseModel),
    };
    individualBaseService = {
      listIndividualsOfKind: jest.fn(),
      isIndividual: jest.fn(),
      retrieveIndividualKind: jest.fn(),
    };
    archivistService = {
      ...devReadings(),
      getRelatedFacts: jest.fn().mockResolvedValue([]),
      getAllRelatedFacts: jest.fn().mockResolvedValue([]),
      getSupertypes: jest.fn().mockResolvedValue([]),
      // The 1273 cone on dev, "is depicted in" among them (#1233); 5138
      // has no subtypes here.
      getConeUids: jest.fn(async (uid: Uid) =>
        uid === "1273"
          ? new Set(["1273", "5046", "5870", "1000004332"])
          : new Set([uid]),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InformationIndividualReader,
        { provide: EntityBaseService, useValue: entityModelService },
        { provide: IndividualBaseService, useValue: individualBaseService },
        { provide: ArchivistService, useValue: archivistService },
      ],
    }).compile();

    reader = module.get<InformationIndividualReader>(
      InformationIndividualReader,
    );
  });

  it("returns base fields with category 'information' and no optional fields when bare", async () => {
    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.uid).toBe(WORK_UID);
    expect(model.name).toBe("TheTuesday minutes");
    expect(model.nature).toBe("individual");
    expect(model.category).toBe("information");
    expect(model.classifiers).toEqual([{ uid: "970100", name: "kind 970100" }]);
    expect(model.carriers).toBeUndefined();
    expect(model.status).toBeUndefined();
  });

  it("says what it is about, what it is an output of, and where a method is mounted (#1233)", async () => {
    const at = (
      factUid: Uid,
      lh: [Uid, string],
      rel: Uid,
      rhUid = WORK_UID,
    ) => ({
      fact_uid: factUid,
      lh_object_uid: lh[0],
      lh_object_name: lh[1],
      rel_type_uid: rel,
      rh_object_uid: rhUid,
      rh_object_name: "TheTuesday minutes",
    });
    archivistService.getAllRelatedFacts.mockResolvedValue([
      at("1", ["1000006709", "TheCollision"], "5046"),
      at("2", ["1000003765", "San Francisco"], "1000004332"), // is depicted in
      at("3", ["1000006800", "the meeting"], "4786"), // output of
      at("4", ["730044", "physical object"], "2069"), // a method mount
      at("5", ["9", "a 1146 parent"], "1146"),
      // the piece about something else: not this one's subject
      at("6", ["1000006709", "TheCollision"], "5046", "1234"),
    ]);

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.about).toEqual([
      { uid: "1000006709", name: "TheCollision" },
      { uid: "1000003765", name: "San Francisco" },
    ]);
    expect(model.output_of).toEqual([
      { uid: "1000006800", name: "the meeting" },
    ]);
    expect(model.input_to).toEqual([]);
    expect(model.method_for_instances_of).toEqual([
      { uid: "730044", name: "physical object" },
    ]);
    expect(model.possessed_by).toEqual([]);
    expect(archivistService.getConeUids).toHaveBeenCalledWith("1273", VC);
  });

  it("leaves versions and parts to Other relations: a piece of information is a value (#1186)", async () => {
    // A 5444 part and a 1393 version on an individual: since #1186 the value
    // model reads them, and migration 031 moved dev's to values.
    archivistService.getAllRelatedFacts.mockResolvedValue([
      {
        fact_uid: "11",
        lh_object_uid: WORK_UID,
        lh_object_name: "TheTuesday minutes",
        rel_type_uid: "5444",
        rel_type_name: "includes",
        rh_object_uid: "1001",
        rh_object_name: "a finding",
      },
      {
        fact_uid: "12",
        lh_object_uid: "1002",
        lh_object_name: "the next minutes",
        rel_type_uid: "1393",
        rel_type_name: "is a next version of",
        rh_object_uid: WORK_UID,
        rh_object_name: "TheTuesday minutes",
      },
    ]);

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.other_relations?.map((group) => group.relation.uid)).toEqual([
      "1393",
      "5444",
    ]);
  });

  it("finds carriers via the bidirectional lookup, filtering rh === self", async () => {
    archivistService.getAllRelatedFacts.mockResolvedValue([
      // carrier-first: carrier > 4996 > information
      {
        fact_uid: "2000000001",
        lh_object_uid: "700001",
        lh_object_name: "TheProposalFile",
        rel_type_uid: "4996",
        rh_object_uid: WORK_UID,
      },
      {
        fact_uid: "2000000002",
        lh_object_uid: "700002",
        lh_object_name: "printout",
        rel_type_uid: "4996",
        rh_object_uid: WORK_UID,
      },
      // reverse-slot 4996 fact (self as carrier of something else) — excluded
      {
        fact_uid: "2000000003",
        lh_object_uid: WORK_UID,
        rel_type_uid: "4996",
        rh_object_uid: "700003",
      },
      // unrelated relation type — excluded
      {
        fact_uid: "2000000004",
        lh_object_uid: "700004",
        rel_type_uid: "4907",
        rh_object_uid: WORK_UID,
      },
    ]);

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.carriers).toEqual([
      { uid: "700001", name: "TheProposalFile" },
      { uid: "700002", name: "printout" },
    ]);
    expect(archivistService.getAllRelatedFacts).toHaveBeenCalledWith(
      WORK_UID,
      VC,
    );
  });

  // The status aspect's value: aspect > 5020 > quality.
  // Adds the aspect's value to the facts stubGraph serves.
  function stubStatusValues(valueByAspect: Record<Uid, string>) {
    const graph = archivistService.getAllRelatedFacts.getMockImplementation();
    archivistService.getAllRelatedFacts.mockImplementation(async (uid: Uid) =>
      valueByAspect[uid] === undefined
        ? (await graph?.(uid)) ?? []
        : [
            {
              fact_uid: "1",
              lh_object_uid: uid,
              rel_type_uid: "5020",
              rh_object_uid: "99",
              rh_object_name: valueByAspect[uid],
            },
          ],
    );
  }

  it("surfaces a possessed 1727 aspect as status, with its value", async () => {
    stubGraph({ statusByUid: { [WORK_UID]: "880001" } });
    stubStatusValues({ "880001": "approved" });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.status).toEqual({
      uid: "880001",
      name: `status of ${WORK_UID}`,
      value: { uid: "99", name: "approved" },
    });
  });

  it("doesn't take a temporal anchor (in 1727's cone) as a status", async () => {
    archivistService.getRelatedFacts.mockImplementation(
      async (_uid: Uid, relTypeUid: Uid) =>
        relTypeUid === "1727"
          ? [
              {
                fact_uid: "3",
                lh_object_uid: WORK_UID,
                rel_type_uid: "4872",
                rh_object_uid: "5",
              },
            ]
          : [],
    );

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.status).toBeUndefined();
  });

  describe("isIndividualInformation", () => {
    it("false for non-individuals", async () => {
      individualBaseService.isIndividual.mockResolvedValue(false);

      await expect(reader.isIndividualInformation(WORK_UID, VC)).resolves.toBe(
        false,
      );
    });

    it("true when the kind's supertypes include information (970002)", async () => {
      individualBaseService.isIndividual.mockResolvedValue(true);
      individualBaseService.retrieveIndividualKind.mockResolvedValue({
        kindUid: "970100",
      });
      archivistService.getSupertypes.mockResolvedValue([
        {
          lh_object_uid: "970100",
          rel_type_uid: "1146",
          rh_object_uid: "970002",
        },
      ]);

      await expect(reader.isIndividualInformation(WORK_UID, VC)).resolves.toBe(
        true,
      );
    });

    it("false when the lineage never reaches 970002", async () => {
      individualBaseService.isIndividual.mockResolvedValue(true);
      individualBaseService.retrieveIndividualKind.mockResolvedValue({
        kindUid: "790300",
      });
      archivistService.getSupertypes.mockResolvedValue([
        {
          lh_object_uid: "790300",
          rel_type_uid: "1146",
          rh_object_uid: "790229",
        },
      ]);

      await expect(reader.isIndividualInformation(WORK_UID, VC)).resolves.toBe(
        false,
      );
    });
  });
});
