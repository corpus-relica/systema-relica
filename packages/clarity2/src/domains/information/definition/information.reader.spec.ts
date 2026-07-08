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
    });

    const model = await reader.retrieveKindOfInformationModel(970100, [1]);

    expect(model).toEqual({
      uid: 970100,
      name: "document",
      nature: "kind",
      category: "information",
      definitions: ["a work of information"],
      supertypes: [970002],
    });
    expect(entityModelService.retrieveKindOfEntityModel).toHaveBeenCalledWith(
      970100,
      [1],
    );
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
