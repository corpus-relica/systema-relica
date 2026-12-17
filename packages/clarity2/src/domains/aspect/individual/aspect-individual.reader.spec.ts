import { Test, TestingModule } from "@nestjs/testing";
import {
  AspectIndividualReader,
  calendarDateOf,
  periodsAt,
  timeOf,
} from "./aspect-individual.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PointInTimeReader } from "../../../foundation/primitives/instancing/point-in-time/point-in-time.reader";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { Uid } from "@relica/types";

// Shaped like dev's Oakland weather aspects (#1156).
const ASPECT = "1000004545";
const STATE = "1000004539";
const VC = ["1"];

const fact = (
  fact_uid: Uid,
  lh: [Uid, string],
  rel: Uid,
  rh: [Uid, string],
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

const possession = fact("2000003686", [STATE, "Oakland - state"], "1727", [
  ASPECT,
  "Oakland - state-temperature",
]);
const classification = fact(
  "2000003685",
  [ASPECT, "Oakland - state-temperature"],
  "1225",
  ["550038", "temperature"],
);

describe("AspectIndividualReader", () => {
  let reader: AspectIndividualReader;
  let archivistService: {
    getRelatedFacts: jest.Mock;
    getAllRelatedFacts: jest.Mock;
  };
  let retrieveIndividualEntityModel: jest.Mock;

  beforeEach(async () => {
    archivistService = {
      getRelatedFacts: jest.fn().mockResolvedValue([]),
      getAllRelatedFacts: jest.fn().mockResolvedValue([]),
    };
    retrieveIndividualEntityModel = jest.fn().mockResolvedValue({
      uid: ASPECT,
      name: "Oakland - state-temperature",
      nature: "individual",
      category: "anything",
      classifiers: [{ uid: "550038", name: "kind 550038" }],
    });
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AspectIndividualReader,
        {
          provide: EntityBaseService,
          useValue: { retrieveIndividualEntityModel },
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

  it("gives a date its day and what it is the time of (#1231)", async () => {
    retrieveIndividualEntityModel.mockResolvedValue({
      uid: "19780514",
      name: "05/14/1978",
      nature: "individual",
      category: "anything",
      classifiers: [{ uid: "550571", name: "kind 550571" }],
    });
    archivistService.getAllRelatedFacts.mockResolvedValue([
      fact("1", ["1000000081", "Marc-Philippe"], "4866", [
        "19780514",
        "Marc’s birthday",
      ]),
    ]);

    const model = await reader.retrieveIndividualAspectModel("19780514", VC);
    expectReadModel(model);

    expect(model.calendar_date).toEqual({ year: 1978, month: 5, day: 14 });
    expect(model.time_of).toEqual([
      {
        relation: { uid: "4866", name: "" },
        thing: { uid: "1000000081", name: "Marc-Philippe" },
        factUid: "1",
      },
    ]);
  });

  it("gives an aspect that isn't a time no date", async () => {
    const model = await read([possession, classification]);
    expectReadModel(model);
    expect(model.calendar_date).toBeNull();
    expect(model.time_of).toEqual([]);
  });

  it("finds the possessor with the aspect on the right-hand side", async () => {
    const model = await read([possession, classification]);
    expectReadModel(model);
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
      fact("1", [ASPECT, "Oakland - state-temperature"], "1727", [
        "9",
        "accuracy",
      ]),
      // 4872 is in 1727's cone; only exactly 1727 counts
      fact("2", ["7", "something"], "4872", [
        ASPECT,
        "Oakland - state-temperature",
      ]),
    ]);
    expectReadModel(model);
    expect(model.possessed_by).toEqual([]);
  });

  it("lists a possessor once even if two facts say so", async () => {
    const model = await read([possession, { ...possession, fact_uid: "3" }]);
    expectReadModel(model);
    expect(model.possessed_by).toHaveLength(1);
  });

  it("reads a quality (5020)", async () => {
    const model = await read([
      fact(
        "2000003683",
        [ASPECT, "Oakland - state-sky condition"],
        "5020",
        ["1000004339", "overcast"],
        { uom_uid: null, uom_name: null },
      ),
    ]);
    expectReadModel(model);
    expect(model.qualification_value).toEqual({
      uid: "1000004339",
      name: "overcast",
      kind: "quality",
      unit: null,
    });
  });

  it("reads a number (5025) with its unit", async () => {
    const model = await read([
      fact(
        "2000003687",
        [ASPECT, "Oakland - state-temperature"],
        "5025",
        ["1000004550", "55.4"],
        { uom_uid: "1000004343", uom_name: "degree Fahrenheit" },
      ),
    ]);
    expectReadModel(model);
    expect(model.qualification_value).toEqual({
      uid: "1000004550",
      name: "55.4",
      kind: "number",
      unit: { uid: "1000004343", name: "degree Fahrenheit" },
    });
  });

  it("leaves the unit out when the fact has none", async () => {
    const model = await read([
      fact("4", [ASPECT, "a"], "5025", ["12", "3"], {
        uom_uid: null,
        uom_name: "",
      }),
    ]);
    expectReadModel(model);
    expect(model.qualification_value?.unit).toBeNull();
  });

  it("has no value when the aspect has neither 5020 nor 5025", async () => {
    const model = await read([possession, classification]);
    expectReadModel(model);
    expect(model.qualification_value).toBeNull();
  });

  it("doesn't read another thing's value as the aspect's", async () => {
    const model = await read([
      fact("5", ["77", "another aspect"], "5020", [ASPECT, "odd"]),
    ]);
    expectReadModel(model);
    expect(model.qualification_value).toBeNull();
  });
});

// Times on dev (#1231).
describe("a time's one-step facts", () => {
  const POINT = "1000006736";
  const PERIOD = "1000007007";

  it("says what a point is the time of, and which periods it starts and ends", () => {
    const facts = [
      fact("2000008129", ["1000006709", "TheCollision"], "4800", [
        POINT,
        "TheCollision - point in time",
      ]),
      fact("3", ["1000006950", "a period"], "1384", [POINT, "p"]),
      fact("4", ["1000006951", "another period"], "1281", [POINT, "p"]),
      // A 1727 possession isn't a time anchor.
      fact("5", ["1", "x"], "1727", [POINT, "p"]),
    ];

    expect(timeOf(POINT, facts)).toEqual([
      {
        relation: { uid: "4800", name: "" },
        thing: { uid: "1000006709", name: "TheCollision" },
        factUid: "2000008129",
      },
    ]);
    expect(periodsAt(POINT, facts, "1384")).toEqual([
      { uid: "1000006950", name: "a period" },
    ]);
    expect(periodsAt(POINT, facts, "1281")).toEqual([
      { uid: "1000006951", name: "another period" },
    ]);
  });

  it("tells a deadline (4871) from an actual period (4872)", () => {
    const facts = [
      fact("10", ["1000006832", "Paint the roof"], "4871", [
        PERIOD,
        "period·1",
      ]),
      fact("11", ["1000001686", "burger assembly"], "4872", [
        PERIOD,
        "period·1",
      ]),
    ];

    expect(timeOf(PERIOD, facts).map((t) => t.relation.uid)).toEqual([
      "4871",
      "4872",
    ]);
  });

  it("reads a date, a month and a year from the UID (#1125)", () => {
    expect(calendarDateOf("19780514")).toEqual({
      year: 1978,
      month: 5,
      day: 14,
    });
    expect(calendarDateOf("20260300")).toEqual({
      year: 2026,
      month: 3,
      day: null,
    });
    expect(calendarDateOf("20260000")).toEqual({
      year: 2026,
      month: null,
      day: null,
    });
    expect(calendarDateOf("1000006736")).toBeNull();
    expect(calendarDateOf("20261340")).toBeNull();
  });
});
