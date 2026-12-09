import {
  OccurrenceIndividualReader,
  involvementsOf,
} from "./occurrence-individual.reader";
import { PointInTimeReader } from "../../../foundation/primitives/instancing/point-in-time/point-in-time.reader";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import {
  devBook,
  devReadings,
} from "../../../foundation/core/entity/__tests__/dev-readings";
import { Uid } from "@relica/types";

/** The 4767 cone's members these facts use. */
const CONE_4767 = new Set([
  "4767",
  "4761",
  "5083",
  "5644",
  "1000006675",
  "1000006676",
]);

const COLLISION = "1000006709";
const ASSEMBLY = "1000001686";

const fact = (
  factUid: Uid,
  lh: Uid,
  rel: Uid,
  relName: string,
  rh: Uid,
  rhName: string,
) => ({
  fact_uid: factUid,
  lh_object_uid: lh,
  rel_type_uid: rel,
  rel_type_name: relName,
  rh_object_uid: rh,
  rh_object_name: rhName,
});

// TheCollision's rows on dev (#1226).
const collisionCone = [
  fact(
    "2000008064",
    COLLISION,
    "5083",
    "involvement as place of occurrence",
    "1000006708",
    "Telegraph & 27th intersection",
  ),
  fact(
    "2000008060",
    COLLISION,
    "5644",
    "involvement as participant",
    "1000006706",
    "Reyes sedan",
  ),
  fact(
    "2000008062",
    COLLISION,
    "1000006675",
    "involvement as driver",
    "1000006703",
    "Dana Reyes",
  ),
  fact(
    "2000008141",
    COLLISION,
    "1000006676",
    "involvement as witness",
    "1000006731",
    "Wren Alvarez",
  ),
];
const collisionFacts = [
  fact(
    "2000008129",
    COLLISION,
    "4800",
    "location in time",
    "1000006736",
    "TheCollision - point in time",
  ),
  ...collisionCone,
];

// The burger assembly: a period, and a 4871 deadline that must not count.
const assemblyFacts = [
  fact(
    "2000009999",
    ASSEMBLY,
    "4871",
    "occurrence within period",
    "1000009998",
    "deadline period",
  ),
  fact(
    "2000002449",
    ASSEMBLY,
    "4872",
    "occurrence during period",
    "1000001702",
    "period·1781204880000",
  ),
];

describe("involvementsOf (#1226)", () => {
  it("lists what is involved, read from the occurrence's end, leaving out the place", () => {
    expect(
      involvementsOf(COLLISION, collisionCone, CONE_4767, devBook()),
    ).toEqual([
      {
        relation: { uid: "5644", name: "has as participant" },
        thing: { uid: "1000006706", name: "Reyes sedan" },
        factUid: "2000008060",
      },
      {
        relation: { uid: "1000006675", name: "involvement as driver" },
        thing: { uid: "1000006703", name: "Dana Reyes" },
        factUid: "2000008062",
      },
      {
        relation: { uid: "1000006676", name: "involvement as witness" },
        thing: { uid: "1000006731", name: "Wren Alvarez" },
        factUid: "2000008141",
      },
    ]);
  });

  it("counts each fact once and only with the occurrence as role 1", () => {
    const rows = [
      collisionCone[1],
      collisionCone[1],
      fact(
        "1",
        "1000006706",
        "5644",
        "involvement as participant",
        COLLISION,
        "TheCollision",
      ),
    ];
    expect(involvementsOf(COLLISION, rows, CONE_4767, devBook())).toHaveLength(
      1,
    );
  });
});

describe("OccurrenceIndividualReader.retrieveIndividualOccurrenceModel (#1230)", () => {
  // TheCollision's other one-step rows on dev, and the burger assembly's.
  const collisionOther = [
    {
      ...fact(
        "2000008200",
        "1000006750",
        "1254",
        "composition of an occurrence",
        COLLISION,
        "TheCollision",
      ),
      lh_object_name: "Blake driving the pickup",
    },
    fact(
      "2000008201",
      COLLISION,
      "1922",
      "causes",
      "1000006760",
      "Reyes cervical strain",
    ),
    fact(
      "2000008202",
      COLLISION,
      "5046",
      "is described in",
      "1000006711",
      "Police Report 26-4411",
    ),
    fact(
      "2000008203",
      COLLISION,
      "1273",
      "is described by information",
      "1000006770",
      "Blake statement",
    ),
    fact(
      "2000008204",
      COLLISION,
      "1727",
      "has aspect",
      "1000006780",
      "TheCollision - severity",
    ),
  ];

  const build = (facts: any[], cone: any[]) => {
    const archivist = {
      ...devReadings(),
      getConeUids: jest.fn(async (uid: Uid) =>
        uid === "4767" ? new Set(CONE_4767) : new Set([uid]),
      ),
      getAllRelatedFacts: jest.fn(async (uid: Uid) =>
        uid === "1000006780"
          ? [
              fact(
                "1",
                "1000006780",
                "1225",
                "is classified as a",
                "990001",
                "severity",
              ),
              fact(
                "2",
                "1000006780",
                "5020",
                "is qualified as",
                "990002",
                "serious",
              ),
            ]
          : [...facts, ...cone],
      ),
    };
    const pointReader = {
      enrichPointInTimeAspect: jest.fn().mockResolvedValue({
        unix_time_ms: 1773513720000,
      }),
    };
    const periodReader = {
      enrichPeriodInTimeAspect: jest.fn().mockResolvedValue({
        start_point: { unix_time_ms: 1781205060000 },
        end_point: { unix_time_ms: 1781205180000 },
        duration_ms: 120000,
      }),
    };
    const reader = new OccurrenceIndividualReader(
      {
        retrieveIndividualEntityModel: jest.fn(async (uid: Uid) => ({
          uid,
          name: "an occurrence",
          nature: "individual",
          category: "anything",
          classifiers: [{ uid: "1000006705", name: "kind 1000006705" }],
        })),
      } as unknown as EntityBaseService,
      {} as IndividualBaseService,
      archivist as unknown as ArchivistService,
      pointReader as unknown as PointInTimeReader,
      periodReader as unknown as PeriodInTimeReader,
    );
    return { reader, archivist };
  };

  it("reads TheCollision's involvements with their phrases, its point, place, parts, causes, information and aspects", async () => {
    const { reader, archivist } = build(
      [...collisionFacts, ...collisionOther],
      collisionCone,
    );

    const model = await reader.retrieveIndividualOccurrenceModel(COLLISION, [
      "1",
    ]);
    expectReadModel(model);

    expect(
      model.involvements.map((i: any) => [i.relation.name, i.thing.name]),
    ).toEqual([
      ["has as participant", "Reyes sedan"],
      ["involvement as driver", "Dana Reyes"],
      ["involvement as witness", "Wren Alvarez"],
    ]);
    expect(model.point_in_time).toEqual({
      uid: "1000006736",
      name: "TheCollision - point in time",
      ms: 1773513720000,
    });
    expect(model.period).toBeNull();
    expect(model.deadline).toBeNull();
    expect(model.place).toEqual({
      uid: "1000006708",
      name: "Telegraph & 27th intersection",
    });
    expect(model.parts).toEqual([
      { uid: "1000006750", name: "Blake driving the pickup" },
    ]);
    expect(model.part_of).toEqual([]);
    expect(model.causes).toEqual([
      { uid: "1000006760", name: "Reyes cervical strain" },
    ]);
    expect(model.caused_by).toEqual([]);
    expect(model.described_in.map((r: any) => r.name)).toEqual([
      "Police Report 26-4411",
      "Blake statement",
    ]);
    expect(model.aspects).toEqual([
      {
        uid: "1000006780",
        name: "TheCollision - severity",
        classifier: { uid: "990001", name: "severity" },
        value: { uid: "990002", name: "serious", kind: "quality", unit: null },
      },
    ]);
    expect(archivist.getConeUids).toHaveBeenCalledWith("4767", ["1"]);
  });

  it("reads the burger assembly's actual period, not a deadline beside it, and its order", async () => {
    const { reader } = build(
      [
        ...assemblyFacts,
        fact(
          "2000002500",
          ASSEMBLY,
          "1388",
          "occurs before",
          "1000001690",
          "serving",
        ),
        {
          ...fact(
            "2000002501",
            "1000001685",
            "1388",
            "occurs before",
            ASSEMBLY,
            "burger assembly",
          ),
          lh_object_name: "patty cooking",
        },
        fact(
          "2000002502",
          ASSEMBLY,
          "4671",
          "begins",
          "1000001700",
          "TheCheeseburger - state",
        ),
      ],
      [],
    );

    const model = await reader.retrieveIndividualOccurrenceModel(ASSEMBLY, [
      "1",
    ]);
    expectReadModel(model);

    expect(model.period).toEqual({
      uid: "1000001702",
      name: "period·1781204880000",
      start_ms: 1781205060000,
      end_ms: 1781205180000,
      duration_ms: 120000,
    });
    expect(model.deadline).toMatchObject({ uid: "1000009998" });
    expect(model.next).toEqual([{ uid: "1000001690", name: "serving" }]);
    expect(model.previous).toEqual([
      { uid: "1000001685", name: "patty cooking" },
    ]);
    expect(model.began_states).toEqual([
      { uid: "1000001700", name: "TheCheeseburger - state" },
    ]);
    expect(model.ended_states).toEqual([]);
    expect(model.point_in_time).toBeNull();
  });
});
