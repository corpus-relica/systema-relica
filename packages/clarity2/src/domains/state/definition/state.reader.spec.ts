import { Test, TestingModule } from "@nestjs/testing";
import { StateReader } from "./state.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { devReadings } from "../../../foundation/core/entity/__tests__/dev-readings";

const INTRINSIC_ASPECT = "5738";
const QUALIFIED_BY_DEFINITION = "5283";

describe("StateReader (#1155)", () => {
  let reader: StateReader;
  let entityModelService: { retrieveKindOfEntityModel: jest.Mock };
  let archivistService: {
    getCoreSample: jest.Mock;
    getAncestors: jest.Mock;
    getRelatedFacts: jest.Mock;
    getAllRelatedFacts: jest.Mock;
  } & ReturnType<typeof devReadings>;

  beforeEach(async () => {
    entityModelService = {
      retrieveKindOfEntityModel: jest.fn().mockResolvedValue({
        uid: "1000004334",
        name: "weather state",
        nature: "kind",
        category: "anything",
        definitions: ["a state of the weather at a place"],
        supertypes: [{ uid: "790123", name: "kind 790123" }],
      }),
    };
    archivistService = {
      getCoreSample: jest.fn().mockResolvedValue([]),
      getAncestors: jest.fn().mockResolvedValue(["790123", "730000"]),
      getRelatedFacts: jest.fn().mockResolvedValue([]),
      getAllRelatedFacts: jest.fn().mockResolvedValue([]),
      ...devReadings(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StateReader,
        { provide: EntityBaseService, useValue: entityModelService },
        { provide: ArchivistService, useValue: archivistService },
      ],
    }).compile();

    reader = module.get(StateReader);
  });

  it("returns the base kind model with category 'state'", async () => {
    const model = await reader.retrieveKindOfStateModel("1000004334", ["1"]);
    expectReadModel(model);

    expect(model).toEqual({
      uid: "1000004334",
      name: "weather state",
      nature: "kind",
      category: "state",
      definitions: ["a state of the weather at a place"],
      supertypes: [{ uid: "790123", name: "kind 790123" }],
      definitive_kinds_of_aspects: [],
      other_relations: [],
    });
    expect(entityModelService.retrieveKindOfEntityModel).toHaveBeenCalledWith(
      "1000004334",
      ["1"],
    );
  });

  it("gives the defining aspects with their values, the kind's own first", async () => {
    archivistService.getCoreSample.mockImplementation(async (_uid, rel) =>
      rel === INTRINSIC_ASPECT
        ? [
            {
              fact_uid: "2",
              lh_object_uid: "790123",
              lh_object_name: "state",
              rel_type_uid: INTRINSIC_ASPECT,
              rh_object_uid: "501",
              rh_object_name: "duration of a state",
            },
            {
              fact_uid: "1",
              lh_object_uid: "1000004334",
              lh_object_name: "weather state",
              rel_type_uid: INTRINSIC_ASPECT,
              rh_object_uid: "502",
              rh_object_name: "sky of a weather state",
            },
          ]
        : [],
    );
    // The value, stored the library's way round (#1251): "clear is by
    // definition a qualification of a sky of a weather state".
    archivistService.getAllRelatedFacts.mockImplementation(async (uid) =>
      uid === "502"
        ? [
            {
              fact_uid: "40",
              lh_object_uid: "910",
              lh_object_name: "clear",
              rel_type_uid: QUALIFIED_BY_DEFINITION,
              rel_type_name: "is by definition a qualification of a",
              rh_object_uid: "502",
              rh_object_name: "sky of a weather state",
            },
          ]
        : [],
    );

    const model = await reader.retrieveKindOfStateModel("1000004334", [
      "1",
      "2",
    ]);
    expectReadModel(model);

    expect(model.definitive_kinds_of_aspects).toEqual([
      {
        uid: "502",
        name: "sky of a weather state",
        grantedBy: { uid: "1000004334", name: "weather state" },
        own: true,
        factUid: "1",
        value: { uid: "910", name: "clear" },
      },
      {
        uid: "501",
        name: "duration of a state",
        grantedBy: { uid: "790123", name: "state" },
        own: false,
        factUid: "2",
        value: null,
      },
    ]);
    expect(archivistService.getCoreSample).toHaveBeenCalledWith(
      "1000004334",
      INTRINSIC_ASPECT,
      ["1", "2"],
    );
    expect(archivistService.getAncestors).toHaveBeenCalledWith("1000004334", [
      "1",
      "2",
    ]);
  });
});
