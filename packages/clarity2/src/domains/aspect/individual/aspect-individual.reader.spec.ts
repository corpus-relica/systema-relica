import { Test, TestingModule } from "@nestjs/testing";
import { AspectIndividualReader } from "./aspect-individual.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PointInTimeReader } from "../../../foundation/primitives/instancing/point-in-time/point-in-time.reader";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";

// Shaped like dev's Oakland weather aspects (#1156).
const ASPECT = 1000004545;
const STATE = 1000004539;
const VC = [1];

const fact = (
  fact_uid: number,
  lh: [number, string],
  rel: number,
  rh: [number, string],
  extra: Record<string, unknown> = {},
) => ({
  fact_uid,
  lh_object_uid: lh[0],
  lh_object_name: lh[1],
  rel_type_uid: rel,
  rh_object_uid: rh[0],
  rh_object_name: rh[1],
  ...extra,
});

const possession = fact(2000003686, [STATE, "Oakland - state"], 1727, [
  ASPECT,
  "Oakland - state-temperature",
]);
const classification = fact(
  2000003685,
  [ASPECT, "Oakland - state-temperature"],
  1225,
  [550038, "temperature"],
);

describe("AspectIndividualReader", () => {
  let reader: AspectIndividualReader;
  let archivistService: {
    getRelatedFacts: jest.Mock;
    getAllRelatedFacts: jest.Mock;
  };

  beforeEach(async () => {
    archivistService = {
      getRelatedFacts: jest.fn().mockResolvedValue([]),
      getAllRelatedFacts: jest.fn().mockResolvedValue([]),
    };
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AspectIndividualReader,
        {
          provide: EntityBaseService,
          useValue: {
            retrieveIndividualEntityModel: jest.fn().mockResolvedValue({
              uid: ASPECT,
              name: "Oakland - state-temperature",
              nature: "individual",
              category: "anything",
              classifiers: [550038],
            }),
          },
        },
        { provide: IndividualBaseService, useValue: {} },
        { provide: ArchivistService, useValue: archivistService },
        { provide: PointInTimeReader, useValue: {} },
        { provide: PeriodInTimeReader, useValue: {} },
      ],
    }).compile();
    reader = module.get(AspectIndividualReader);
  });

  const read = (facts: any[]) => {
    archivistService.getAllRelatedFacts.mockResolvedValue(facts);
    return reader.retrieveIndividualAspectModel(ASPECT, VC);
  };

  it("finds the possessor with the aspect on the right-hand side", async () => {
    const model = await read([possession, classification]);
    expect(model.category).toBe("aspect");
    expect(model.possessed_by).toEqual([
      { uid: STATE, name: "Oakland - state" },
    ]);
    expect(archivistService.getAllRelatedFacts).toHaveBeenCalledWith(
      ASPECT,
      VC,
    );
  });

  it("doesn't take aspects the aspect has, or temporal anchors, as possessors", async () => {
    const model = await read([
      // the aspect itself having an aspect: it is the possessor there
      fact(1, [ASPECT, "Oakland - state-temperature"], 1727, [9, "accuracy"]),
      // 4872 is in 1727's cone; only exactly 1727 counts
      fact(2, [7, "something"], 4872, [ASPECT, "Oakland - state-temperature"]),
    ]);
    expect(model.possessed_by).toEqual([]);
  });

  it("lists a possessor once even if two facts say so", async () => {
    const model = await read([possession, { ...possession, fact_uid: 3 }]);
    expect(model.possessed_by).toHaveLength(1);
  });

  it("reads a quality (5020)", async () => {
    const model = await read([
      fact(
        2000003683,
        [ASPECT, "Oakland - state-sky condition"],
        5020,
        [1000004339, "overcast"],
        { uom_uid: null, uom_name: null },
      ),
    ]);
    expect(model.qualification_value).toEqual({
      uid: 1000004339,
      name: "overcast",
      kind: "quality",
      unit: null,
    });
  });

  it("reads a number (5025) with its unit", async () => {
    const model = await read([
      fact(
        2000003687,
        [ASPECT, "Oakland - state-temperature"],
        5025,
        [1000004550, "55.4"],
        { uom_uid: "1000004343", uom_name: "degree Fahrenheit" },
      ),
    ]);
    expect(model.qualification_value).toEqual({
      uid: 1000004550,
      name: "55.4",
      kind: "number",
      unit: { uid: 1000004343, name: "degree Fahrenheit" },
    });
  });

  it("leaves the unit out when the fact has none", async () => {
    const model = await read([
      fact(4, [ASPECT, "a"], 5025, [12, "3"], { uom_uid: 0, uom_name: "" }),
    ]);
    expect(model.qualification_value?.unit).toBeNull();
  });

  it("has no value when the aspect has neither 5020 nor 5025", async () => {
    const model = await read([possession, classification]);
    expect(model.qualification_value).toBeNull();
  });

  it("doesn't read another thing's value as the aspect's", async () => {
    const model = await read([
      fact(5, [77, "another aspect"], 5020, [ASPECT, "odd"]),
    ]);
    expect(model.qualification_value).toBeNull();
  });
});
