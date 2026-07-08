import { Test, TestingModule } from "@nestjs/testing";
import { InformationIndividualReader } from "./information-individual.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

const WORK_UID = 490211;
const VC = [1];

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
  };

  const baseModel = {
    uid: WORK_UID,
    name: "TheTuesday minutes",
    nature: "individual" as const,
    category: "anything" as const,
    classifiers: [970100],
  };

  // Configure the fact graph the mocked ArchivistService serves.
  // slices: work > 5444 > slice; succession: newerSlice > 1393 > olderSlice;
  // status: entity > 1727 > aspect.
  function stubGraph(opts: {
    slices?: number[];
    succession?: Array<[number, number]>;
    statusByUid?: Record<number, number>;
  }) {
    const { slices = [], succession = [], statusByUid = {} } = opts;
    archivistService.getRelatedFacts.mockImplementation(
      async (uid: number, relTypeUid: number) => {
        if (relTypeUid === 5444 && uid === WORK_UID) {
          return slices.map((s) => ({
            lh_object_uid: WORK_UID,
            rel_type_uid: 5444,
            rh_object_uid: s,
          }));
        }
        if (relTypeUid === 1393) {
          return succession
            .filter(([newer]) => newer === uid)
            .map(([newer, older]) => ({
              lh_object_uid: newer,
              rel_type_uid: 1393,
              rh_object_uid: older,
            }));
        }
        if (relTypeUid === 1727 && statusByUid[uid] !== undefined) {
          return [
            {
              lh_object_uid: uid,
              rel_type_uid: 1727,
              rh_object_uid: statusByUid[uid],
            },
          ];
        }
        return [];
      },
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
      getRelatedFacts: jest.fn().mockResolvedValue([]),
      getAllRelatedFacts: jest.fn().mockResolvedValue([]),
      getSupertypes: jest.fn().mockResolvedValue([]),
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
    const model = await reader.retrieveIndividualInformationModel(
      WORK_UID,
      VC,
    );

    expect(model.uid).toBe(WORK_UID);
    expect(model.name).toBe("TheTuesday minutes");
    expect(model.nature).toBe("individual");
    expect(model.category).toBe("information");
    expect(model.classifiers).toEqual([970100]);
    expect(model.versions).toBeUndefined();
    expect(model.current_version).toBeUndefined();
    expect(model.carriers).toBeUndefined();
    expect(model.status).toBeUndefined();
  });

  it("single slice with no 1393 is both the only version and the current version", async () => {
    stubGraph({ slices: [1001] });

    const model = await reader.retrieveIndividualInformationModel(
      WORK_UID,
      VC,
    );

    expect(model.versions).toEqual([1001]);
    expect(model.current_version).toBe(1001);
  });

  it("orders a three-slice chain oldest → newest and picks the 1393-head as current", async () => {
    // v3 > 1393 > v2, v2 > 1393 > v1 — head is v3
    stubGraph({
      slices: [1002, 1001, 1003], // deliberately unordered from 5444
      succession: [
        [1003, 1002],
        [1002, 1001],
      ],
    });

    const model = await reader.retrieveIndividualInformationModel(
      WORK_UID,
      VC,
    );

    expect(model.versions).toEqual([1001, 1002, 1003]);
    expect(model.current_version).toBe(1003);
  });

  it("ignores 1393 edges pointing outside the slice set", async () => {
    stubGraph({
      slices: [1001, 1002],
      succession: [
        [1002, 1001],
        [1002, 9999], // foreign succession target — not a slice of this work
      ],
    });

    const model = await reader.retrieveIndividualInformationModel(
      WORK_UID,
      VC,
    );

    expect(model.versions).toEqual([1001, 1002]);
    expect(model.current_version).toBe(1002);
  });

  it("throws on a forked chain (two heads)", async () => {
    // v2 and v3 both supersede v1 → two heads
    stubGraph({
      slices: [1001, 1002, 1003],
      succession: [
        [1002, 1001],
        [1003, 1001],
      ],
    });

    await expect(
      reader.retrieveIndividualInformationModel(WORK_UID, VC),
    ).rejects.toThrow(/Malformed version chain for 490211: 2 head slices/);
  });

  it("throws on a 1393 cycle (zero heads)", async () => {
    stubGraph({
      slices: [1001, 1002],
      succession: [
        [1002, 1001],
        [1001, 1002],
      ],
    });

    await expect(
      reader.retrieveIndividualInformationModel(WORK_UID, VC),
    ).rejects.toThrow(/Malformed version chain for 490211: 0 head slices/);
  });

  it("finds carriers via the bidirectional lookup, filtering rh === self", async () => {
    archivistService.getAllRelatedFacts.mockResolvedValue([
      // carrier-first: carrier > 4996 > information
      { lh_object_uid: 700001, rel_type_uid: 4996, rh_object_uid: WORK_UID },
      { lh_object_uid: 700002, rel_type_uid: 4996, rh_object_uid: WORK_UID },
      // reverse-slot 4996 fact (self as carrier of something else) — excluded
      { lh_object_uid: WORK_UID, rel_type_uid: 4996, rh_object_uid: 700003 },
      // unrelated relation type — excluded
      { lh_object_uid: 700004, rel_type_uid: 4907, rh_object_uid: WORK_UID },
    ]);

    const model = await reader.retrieveIndividualInformationModel(
      WORK_UID,
      VC,
    );

    expect(model.carriers).toEqual([700001, 700002]);
    expect(archivistService.getAllRelatedFacts).toHaveBeenCalledWith(
      WORK_UID,
      VC,
    );
  });

  it("surfaces a possessed 1727 aspect as status", async () => {
    stubGraph({ statusByUid: { [WORK_UID]: 880001 } });

    const model = await reader.retrieveIndividualInformationModel(
      WORK_UID,
      VC,
    );

    expect(model.status).toBe(880001);
  });

  describe("isIndividualInformation", () => {
    it("false for non-individuals", async () => {
      individualBaseService.isIndividual.mockResolvedValue(false);

      await expect(
        reader.isIndividualInformation(WORK_UID, VC),
      ).resolves.toBe(false);
    });

    it("true when the kind's supertypes include information (970002)", async () => {
      individualBaseService.isIndividual.mockResolvedValue(true);
      individualBaseService.retrieveIndividualKind.mockResolvedValue({
        kindUid: 970100,
      });
      archivistService.getSupertypes.mockResolvedValue([
        { lh_object_uid: 970100, rel_type_uid: 1146, rh_object_uid: 970002 },
      ]);

      await expect(
        reader.isIndividualInformation(WORK_UID, VC),
      ).resolves.toBe(true);
    });

    it("false when the lineage never reaches 970002", async () => {
      individualBaseService.isIndividual.mockResolvedValue(true);
      individualBaseService.retrieveIndividualKind.mockResolvedValue({
        kindUid: 790300,
      });
      archivistService.getSupertypes.mockResolvedValue([
        { lh_object_uid: 790300, rel_type_uid: 1146, rh_object_uid: 790229 },
      ]);

      await expect(
        reader.isIndividualInformation(WORK_UID, VC),
      ).resolves.toBe(false);
    });
  });
});
