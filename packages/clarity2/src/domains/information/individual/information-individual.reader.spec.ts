import { Test, TestingModule } from "@nestjs/testing";
import { InformationIndividualReader } from "./information-individual.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { devReadings } from "../../../foundation/core/entity/__tests__/dev-readings";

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
    getConeUids: jest.Mock;
  };

  const baseModel = {
    uid: WORK_UID,
    name: "TheTuesday minutes",
    nature: "individual" as const,
    category: "anything" as const,
    classifiers: [{ uid: 970100, name: "kind 970100" }],
  };

  // Configure the fact graph the mocked ArchivistService serves.
  // slices: work > 5444 > slice; succession: newerSlice > 1393 > olderSlice;
  // status: entity > 1727 > aspect. An entity's own facts (both sides) come
  // from getAllRelatedFacts; the 1393 edges between candidates from each
  // candidate's getRelatedFacts (#1248).
  function stubGraph(opts: {
    slices?: number[];
    succession?: Array<[number, number]>;
    statusByUid?: Record<number, number>;
  }) {
    const { slices = [], succession = [], statusByUid = {} } = opts;
    const successionFacts = succession.map(([newer, older], i) => ({
      fact_uid: 1900000000 + i,
      lh_object_uid: newer,
      lh_object_name: `v${newer}`,
      rel_type_uid: 1393,
      rel_type_name: "is a next version of",
      rh_object_uid: older,
      rh_object_name: `v${older}`,
    }));
    archivistService.getAllRelatedFacts.mockImplementation(
      async (uid: number) => [
        ...(uid === WORK_UID
          ? slices.map((s, i) => ({
              fact_uid: 1800000000 + i,
              lh_object_uid: WORK_UID,
              lh_object_name: "TheTuesday minutes",
              rel_type_uid: 5444,
              rel_type_name: "includes",
              rh_object_uid: s,
              rh_object_name: `v${s}`,
            }))
          : []),
        ...successionFacts.filter(
          (f) => f.lh_object_uid === uid || f.rh_object_uid === uid,
        ),
        ...(statusByUid[uid] !== undefined
          ? [
              {
                fact_uid: 2000000000 + uid,
                lh_object_uid: uid,
                rel_type_uid: 1727,
                rel_type_name: "has aspect",
                rh_object_uid: statusByUid[uid],
                rh_object_name: `status of ${uid}`,
              },
            ]
          : []),
      ],
    );
    archivistService.getRelatedFacts.mockImplementation(
      async (uid: number, relTypeUid: number) =>
        relTypeUid === 1393
          ? successionFacts.filter((f) => f.lh_object_uid === uid)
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
      getConeUids: jest.fn(async (uid: number) =>
        uid === 1273 ? new Set([1273, 5046, 5870, 1000004332]) : new Set([uid]),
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
    expect(model.classifiers).toEqual([{ uid: 970100, name: "kind 970100" }]);
    expect(model.versions).toBeUndefined();
    expect(model.current_version).toBeUndefined();
    expect(model.carriers).toBeUndefined();
    expect(model.status).toBeUndefined();
  });

  it("says what it is about, what it is an output of, and where a method is mounted (#1233)", async () => {
    const at = (
      factUid: number,
      lh: [number, string],
      rel: number,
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
      at(1, [1000006709, "TheCollision"], 5046),
      at(2, [1000003765, "San Francisco"], 1000004332), // is depicted in
      at(3, [1000006800, "the meeting"], 4786), // output of
      at(4, [730044, "physical object"], 2069), // a method mount
      at(5, [9, "a 1146 parent"], 1146),
      // the piece about something else: not this one's subject
      at(6, [1000006709, "TheCollision"], 5046, 1234),
    ]);

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.about).toEqual([
      { uid: 1000006709, name: "TheCollision" },
      { uid: 1000003765, name: "San Francisco" },
    ]);
    expect(model.output_of).toEqual([{ uid: 1000006800, name: "the meeting" }]);
    expect(model.input_to).toEqual([]);
    expect(model.method_for_instances_of).toEqual([
      { uid: 730044, name: "physical object" },
    ]);
    expect(model.possessed_by).toEqual([]);
    expect(archivistService.getConeUids).toHaveBeenCalledWith(1273, VC);
  });

  it("an included piece with no 1393 is a part, not a version (#1156)", async () => {
    // Shaped like Blake statement > 5444 > "Blake: Reyes ran the red light".
    stubGraph({ slices: [1001] });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions).toBeUndefined();
    expect(model.current_version).toBeUndefined();
    expect(model.includes).toEqual([{ uid: 1001, name: "v1001" }]);
  });

  it("tells chained versions from the other parts", async () => {
    stubGraph({ slices: [1001, 1002, 2001], succession: [[1002, 1001]] });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions).toEqual([
      { uid: 1001, name: "v1001", status: null },
      { uid: 1002, name: "v1002", status: null },
    ]);
    expect(model.current_version).toEqual({ uid: 1002, name: "v1002" });
    expect(model.includes).toEqual([{ uid: 2001, name: "v2001" }]);
  });

  it("lists several unchained parts without failing (#1156)", async () => {
    // Shaped like Police Report 26-4411 and its three findings.
    stubGraph({ slices: [2001, 2002, 2003] });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions).toBeUndefined();
    expect(model.includes?.map((p) => p.uid)).toEqual([2001, 2002, 2003]);
  });

  it("takes versions of this one (version > 1393 > self) as versions, by UID when unchained", async () => {
    // Shaped like the library's "MSS SP-75, 1993 edition" and "1998 edition".
    archivistService.getAllRelatedFacts.mockResolvedValue([
      {
        lh_object_uid: 3002,
        lh_object_name: "1998 edition",
        rel_type_uid: 1393,
        rh_object_uid: WORK_UID,
      },
      {
        lh_object_uid: 3001,
        lh_object_name: "1993 edition",
        rel_type_uid: 1393,
        rh_object_uid: WORK_UID,
      },
    ]);

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions?.map((v) => v.name)).toEqual([
      "1993 edition",
      "1998 edition",
    ]);
    expect(model.current_version).toBeUndefined();
  });

  it("says what includes this piece", async () => {
    archivistService.getAllRelatedFacts.mockResolvedValue([
      {
        lh_object_uid: 1000006762,
        lh_object_name: "Blake statement",
        rel_type_uid: 5444,
        rh_object_uid: WORK_UID,
      },
    ]);

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.included_in).toEqual([
      { uid: 1000006762, name: "Blake statement" },
    ]);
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

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions?.map((v) => v.uid)).toEqual([1001, 1002, 1003]);
    expect(model.current_version?.uid).toBe(1003);
  });

  it("ignores 1393 edges pointing outside the slice set", async () => {
    stubGraph({
      slices: [1001, 1002],
      succession: [
        [1002, 1001],
        [1002, 9999], // foreign succession target — not a slice of this work
      ],
    });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions?.map((v) => v.uid)).toEqual([1001, 1002]);
    expect(model.current_version?.uid).toBe(1002);
  });

  it("lists a forked chain by UID with no current version", async () => {
    // v2 and v3 both supersede v1 → two heads
    stubGraph({
      slices: [1001, 1002, 1003],
      succession: [
        [1002, 1001],
        [1003, 1001],
      ],
    });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions?.map((v) => v.uid)).toEqual([1001, 1002, 1003]);
    expect(model.current_version).toBeUndefined();
  });

  it("lists a 1393 cycle by UID with no current version", async () => {
    stubGraph({
      slices: [1001, 1002],
      succession: [
        [1002, 1001],
        [1001, 1002],
      ],
    });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions?.map((v) => v.uid)).toEqual([1001, 1002]);
    expect(model.current_version).toBeUndefined();
  });

  it("finds carriers via the bidirectional lookup, filtering rh === self", async () => {
    archivistService.getAllRelatedFacts.mockResolvedValue([
      // carrier-first: carrier > 4996 > information
      {
        lh_object_uid: 700001,
        lh_object_name: "TheProposalFile",
        rel_type_uid: 4996,
        rh_object_uid: WORK_UID,
      },
      {
        lh_object_uid: 700002,
        lh_object_name: "printout",
        rel_type_uid: 4996,
        rh_object_uid: WORK_UID,
      },
      // reverse-slot 4996 fact (self as carrier of something else) — excluded
      { lh_object_uid: WORK_UID, rel_type_uid: 4996, rh_object_uid: 700003 },
      // unrelated relation type — excluded
      { lh_object_uid: 700004, rel_type_uid: 4907, rh_object_uid: WORK_UID },
    ]);

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.carriers).toEqual([
      { uid: 700001, name: "TheProposalFile" },
      { uid: 700002, name: "printout" },
    ]);
    expect(archivistService.getAllRelatedFacts).toHaveBeenCalledWith(
      WORK_UID,
      VC,
    );
  });

  // The status aspect's value: aspect > 5020 > quality.
  // Adds the aspects' values to the facts stubGraph serves.
  function stubStatusValues(valueByAspect: Record<number, string>) {
    const graph = archivistService.getAllRelatedFacts.getMockImplementation();
    archivistService.getAllRelatedFacts.mockImplementation(
      async (uid: number) =>
        valueByAspect[uid] === undefined
          ? (await graph?.(uid)) ?? []
          : [
              {
                fact_uid: 1,
                lh_object_uid: uid,
                rel_type_uid: 5020,
                rh_object_uid: 99,
                rh_object_name: valueByAspect[uid],
              },
            ],
    );
  }

  it("surfaces a possessed 1727 aspect as status, with its value", async () => {
    stubGraph({ statusByUid: { [WORK_UID]: 880001 } });
    stubStatusValues({ 880001: "approved" });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.status).toEqual({
      uid: 880001,
      name: `status of ${WORK_UID}`,
      value: { uid: 99, name: "approved" },
    });
  });

  it("gives each version its status, and the work the current version's (#1156)", async () => {
    // Shaped like TheProposalDraft: the statuses sit on the slices.
    stubGraph({
      slices: [1001, 1002],
      succession: [[1002, 1001]],
      statusByUid: { 1001: 880001, 1002: 880002 },
    });
    stubStatusValues({ 880001: "in progress", 880002: "under review" });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.versions?.map((v) => v.status?.value?.name)).toEqual([
      "in progress",
      "under review",
    ]);
    expect(model.status?.uid).toBe(880002);
    expect(model.status?.value?.name).toBe("under review");
  });

  it("keeps the work's own status over its current version's", async () => {
    stubGraph({
      slices: [1001, 1002],
      succession: [[1002, 1001]],
      statusByUid: { [WORK_UID]: 880000, 1002: 880002 },
    });

    const model = await reader.retrieveIndividualInformationModel(WORK_UID, VC);
    expectReadModel(model);

    expect(model.status?.uid).toBe(880000);
    expect(model.status?.value).toBeNull();
  });

  it("doesn't take a temporal anchor (in 1727's cone) as a status", async () => {
    archivistService.getRelatedFacts.mockImplementation(
      async (_uid: number, relTypeUid: number) =>
        relTypeUid === 1727
          ? [
              {
                fact_uid: 3,
                lh_object_uid: WORK_UID,
                rel_type_uid: 4872,
                rh_object_uid: 5,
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
        kindUid: 970100,
      });
      archivistService.getSupertypes.mockResolvedValue([
        { lh_object_uid: 970100, rel_type_uid: 1146, rh_object_uid: 970002 },
      ]);

      await expect(reader.isIndividualInformation(WORK_UID, VC)).resolves.toBe(
        true,
      );
    });

    it("false when the lineage never reaches 970002", async () => {
      individualBaseService.isIndividual.mockResolvedValue(true);
      individualBaseService.retrieveIndividualKind.mockResolvedValue({
        kindUid: 790300,
      });
      archivistService.getSupertypes.mockResolvedValue([
        { lh_object_uid: 790300, rel_type_uid: 1146, rh_object_uid: 790229 },
      ]);

      await expect(reader.isIndividualInformation(WORK_UID, VC)).resolves.toBe(
        false,
      );
    });
  });
});
