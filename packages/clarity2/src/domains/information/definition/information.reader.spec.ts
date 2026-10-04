import { Test, TestingModule } from "@nestjs/testing";
import { InformationReader } from "./information.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

describe("InformationReader", () => {
  let reader: InformationReader;
  let entityModelService: { retrieveKindOfEntityModel: jest.Mock };
  let archivistService: { getKindValues: jest.Mock };

  beforeEach(async () => {
    entityModelService = {
      retrieveKindOfEntityModel: jest.fn(),
    };
    archivistService = {
      getKindValues: jest
        .fn()
        .mockResolvedValue({ values: [], total: 0, valueOf: [] }),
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
      uid: 970100,
      name: "document",
      nature: "kind",
      category: "anything",
      definitions: ["a work of information"],
      supertypes: [970002],
    });

    const model = await reader.retrieveKindOfInformationModel(970100, [1]);

    expect(model).toEqual({
      uid: 970100,
      name: "document",
      nature: "kind",
      category: "information",
      definitions: ["a work of information"],
      supertypes: [970002],
      values: [],
      values_total: 0,
      value_of: [],
    });
    expect(entityModelService.retrieveKindOfEntityModel).toHaveBeenCalledWith(
      970100,
      [1],
    );
  });

  it("lists its pieces of information as its values, the first 25 (#1156)", async () => {
    entityModelService.retrieveKindOfEntityModel.mockResolvedValue({
      uid: 970002,
      name: "information",
      nature: "kind",
      category: "anything",
      definitions: [],
      supertypes: [790229],
    });
    archivistService.getKindValues.mockResolvedValue({
      values: [{ uid: 1000000075, name: "Test Information" }],
      total: 9,
      valueOf: [],
    });

    const model = await reader.retrieveKindOfInformationModel(970002, [1]);

    expect(model.values).toEqual([
      { uid: 1000000075, name: "Test Information" },
    ]);
    expect(model.values_total).toBe(9);
    expect(archivistService.getKindValues).toHaveBeenCalledWith(
      970002,
      [1],
      25,
    );
  });

  it("says what a piece of information is a value of (#1156)", async () => {
    entityModelService.retrieveKindOfEntityModel.mockResolvedValue({
      uid: 1000000075,
      name: "Test Information",
      nature: "qualification",
      category: "anything",
      definitions: [],
      supertypes: [],
    });
    archivistService.getKindValues.mockResolvedValue({
      values: [],
      total: 0,
      valueOf: [{ uid: 970002, name: "information" }],
    });

    const model = await reader.retrieveKindOfInformationModel(1000000075, [1]);

    expect(model.value_of).toEqual([{ uid: 970002, name: "information" }]);
  });

  it("propagates base-model errors", async () => {
    entityModelService.retrieveKindOfEntityModel.mockRejectedValue(
      new Error("boom"),
    );

    await expect(reader.retrieveKindOfInformationModel(970100)).rejects.toThrow(
      "boom",
    );
  });
});
