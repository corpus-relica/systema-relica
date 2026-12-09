import { Test, TestingModule } from "@nestjs/testing";
import { InformationReader } from "./information.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { devReadings } from "../../../foundation/core/entity/__tests__/dev-readings";

describe("InformationReader", () => {
  let reader: InformationReader;
  let entityModelService: { retrieveKindOfEntityModel: jest.Mock };
  let archivistService: { getAllRelatedFacts: jest.Mock };

  beforeEach(async () => {
    entityModelService = {
      retrieveKindOfEntityModel: jest.fn(),
    };

    archivistService = {
      getAllRelatedFacts: jest.fn().mockResolvedValue([]),
      ...devReadings(),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InformationReader,
        { provide: EntityBaseService, useValue: entityModelService },
        { provide: ArchivistService, useValue: archivistService },
      ],
    }).compile();

    reader = module.get<InformationReader>(InformationReader);
  });

  it("returns the base kind model with category 'information'", async () => {
    entityModelService.retrieveKindOfEntityModel.mockResolvedValue({
      uid: "970100",
      name: "document",
      nature: "kind",
      category: "anything",
      definitions: ["a work of information"],
      supertypes: [{ uid: "970002", name: "kind 970002" }],
      values: [],
      values_total: 0,
      value_of: [],
    });

    const model = await reader.retrieveKindOfInformationModel("970100", ["1"]);
    expectReadModel(model);

    expect(model).toEqual({
      uid: "970100",
      name: "document",
      nature: "kind",
      category: "information",
      definitions: ["a work of information"],
      supertypes: [{ uid: "970002", name: "kind 970002" }],
      values: [],
      values_total: 0,
      value_of: [],
      about: [],
      other_relations: [],
    });
    expect(entityModelService.retrieveKindOfEntityModel).toHaveBeenCalledWith(
      "970100",
      ["1"],
    );
  });

  // The base kind model reads the values for every kind since #1226; its
  // values are its pieces of information (#1121).
  it("keeps the base model's pieces of information (#1156)", async () => {
    entityModelService.retrieveKindOfEntityModel.mockResolvedValue({
      uid: "970002",
      name: "information",
      nature: "kind",
      category: "anything",
      definitions: [],
      supertypes: [{ uid: "790229", name: "kind 790229" }],
      values: [{ uid: "1000000075", name: "Test Information" }],
      values_total: 9,
      value_of: [],
    });

    const model = await reader.retrieveKindOfInformationModel("970002", ["1"]);
    expectReadModel(model);

    expect(model.values).toEqual([
      { uid: "1000000075", name: "Test Information" },
    ]);
    expect(model.values_total).toBe(9);
  });

  it("says what it is by definition information about (5620, information first, #1233)", async () => {
    entityModelService.retrieveKindOfEntityModel.mockResolvedValue({
      uid: "990200",
      name: "incident report",
      nature: "kind",
      category: "anything",
      definitions: [],
      supertypes: [{ uid: "970002", name: "kind 970002" }],
    });
    archivistService.getAllRelatedFacts.mockResolvedValue([
      {
        fact_uid: "1",
        lh_object_uid: "990200",
        lh_object_name: "incident report",
        rel_type_uid: "5620",
        rel_type_name: "is by definition information about a",
        rh_object_uid: "990300",
        rh_object_name: "incident",
      },
    ]);

    const model = await reader.retrieveKindOfInformationModel("990200", ["1"]);
    expectReadModel(model);

    expect(model.about).toEqual([{ uid: "990300", name: "incident" }]);
  });

  it("reads a 5620 fact stored subject first the same way (#1248)", async () => {
    entityModelService.retrieveKindOfEntityModel.mockResolvedValue({
      uid: "990200",
      name: "incident report",
      nature: "kind",
      category: "anything",
      definitions: [],
      supertypes: [{ uid: "970002", name: "kind 970002" }],
    });
    archivistService.getAllRelatedFacts.mockResolvedValue([
      {
        fact_uid: "1",
        lh_object_uid: "990300",
        lh_object_name: "incident",
        rel_type_uid: "5620",
        rel_type_name: "can by definition be described by",
        rh_object_uid: "990200",
        rh_object_name: "incident report",
      },
    ]);

    const model = await reader.retrieveKindOfInformationModel("990200", ["1"]);
    expectReadModel(model);

    expect(model.about).toEqual([{ uid: "990300", name: "incident" }]);
    expect(model.other_relations).toEqual([]);
  });

  it("propagates base-model errors", async () => {
    entityModelService.retrieveKindOfEntityModel.mockRejectedValue(
      new Error("boom"),
    );

    await expect(
      reader.retrieveKindOfInformationModel("970100"),
    ).rejects.toThrow("boom");
  });
});
