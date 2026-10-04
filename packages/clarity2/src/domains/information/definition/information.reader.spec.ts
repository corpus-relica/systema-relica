import { Test, TestingModule } from "@nestjs/testing";
import { InformationReader } from "./information.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";

describe("InformationReader", () => {
  let reader: InformationReader;
  let entityModelService: { retrieveKindOfEntityModel: jest.Mock };

  beforeEach(async () => {
    entityModelService = {
      retrieveKindOfEntityModel: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InformationReader,
        { provide: EntityBaseService, useValue: entityModelService },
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
      values: [],
      values_total: 0,
      value_of: [],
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

  // The base kind model reads the values for every kind since #1226; its
  // values are its pieces of information (#1121).
  it("keeps the base model's pieces of information (#1156)", async () => {
    entityModelService.retrieveKindOfEntityModel.mockResolvedValue({
      uid: 970002,
      name: "information",
      nature: "kind",
      category: "anything",
      definitions: [],
      supertypes: [790229],
      values: [{ uid: 1000000075, name: "Test Information" }],
      values_total: 9,
      value_of: [],
    });

    const model = await reader.retrieveKindOfInformationModel(970002, [1]);

    expect(model.values).toEqual([
      { uid: 1000000075, name: "Test Information" },
    ]);
    expect(model.values_total).toBe(9);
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
