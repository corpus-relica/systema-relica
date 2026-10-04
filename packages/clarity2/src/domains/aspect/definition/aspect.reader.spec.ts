import { Test, TestingModule } from "@nestjs/testing";
import { AspectReader } from "./aspect.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

describe("AspectReader (#1156)", () => {
  let reader: AspectReader;
  let archivistService: { getKindValues: jest.Mock };

  beforeEach(async () => {
    archivistService = { getKindValues: jest.fn() };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AspectReader,
        {
          provide: EntityBaseService,
          useValue: {
            retrieveKindOfEntityModel: jest.fn().mockResolvedValue({
              uid: 1000004336,
              name: "sky condition",
              nature: "kind",
              category: "anything",
              definitions: [],
              supertypes: [790229],
            }),
          },
        },
        { provide: ArchivistService, useValue: archivistService },
      ],
    }).compile();
    reader = module.get(AspectReader);
  });

  it("lists the kind's values, the first 25, with how many there are", async () => {
    archivistService.getKindValues.mockResolvedValue({
      values: [
        { uid: 1000004337, name: "clear" },
        { uid: 1000004339, name: "overcast" },
      ],
      total: 3,
      valueOf: [],
    });

    const model = await reader.retrieveKindOfAspectModel(1000004336, [1]);

    expect(model.category).toBe("aspect");
    expect(model.values).toHaveLength(2);
    expect(model.values_total).toBe(3);
    expect(model.value_of).toEqual([]);
    expect(archivistService.getKindValues).toHaveBeenCalledWith(
      1000004336,
      [1],
      25,
    );
  });

  it("says what a value is a value of", async () => {
    archivistService.getKindValues.mockResolvedValue({
      values: [],
      total: 0,
      valueOf: [{ uid: 1000004336, name: "sky condition" }],
    });

    const model = await reader.retrieveKindOfAspectModel(1000004339, [1]);

    expect(model.value_of).toEqual([
      { uid: 1000004336, name: "sky condition" },
    ]);
  });
});
