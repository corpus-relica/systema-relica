import { Test, TestingModule } from "@nestjs/testing";
import { AspectReader } from "./aspect.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";

describe("AspectReader (#1156)", () => {
  let reader: AspectReader;
  let entityModelService: { retrieveKindOfEntityModel: jest.Mock };

  beforeEach(async () => {
    entityModelService = { retrieveKindOfEntityModel: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AspectReader,
        { provide: EntityBaseService, useValue: entityModelService },
      ],
    }).compile();
    reader = module.get(AspectReader);
  });

  // The base kind model reads the values for every kind since #1226.
  it("keeps the base model's values and calls it an aspect", async () => {
    entityModelService.retrieveKindOfEntityModel.mockResolvedValue({
      uid: "1000004336",
      name: "sky condition",
      nature: "kind",
      category: "anything",
      definitions: [],
      supertypes: [{ uid: "790229", name: "kind 790229" }],
      values: [
        { uid: "1000004337", name: "clear" },
        { uid: "1000004339", name: "overcast" },
      ],
      values_total: 3,
      value_of: [],
    });

    const model = await reader.retrieveKindOfAspectModel("1000004336", ["1"]);
    expectReadModel(model);

    expect(model.category).toBe("aspect");
    expect(model.values).toHaveLength(2);
    expect(model.values_total).toBe(3);
    expect(model.value_of).toEqual([]);
    expect(entityModelService.retrieveKindOfEntityModel).toHaveBeenCalledWith(
      "1000004336",
      ["1"],
    );
  });
});
