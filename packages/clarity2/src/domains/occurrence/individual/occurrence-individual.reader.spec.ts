import {
  OccurrenceIndividualReader,
  involvementsOf,
  locationInTimeOf,
} from "./occurrence-individual.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";

const COLLISION = 1000006709;
const ASSEMBLY = 1000001686;

const fact = (
  factUid: number,
  lh: number,
  rel: number,
  relName: string,
  rh: number,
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
    2000008064,
    COLLISION,
    5083,
    "involvement as place of occurrence",
    1000006708,
    "Telegraph & 27th intersection",
  ),
  fact(
    2000008060,
    COLLISION,
    5644,
    "involvement as participant",
    1000006706,
    "Reyes sedan",
  ),
  fact(
    2000008062,
    COLLISION,
    1000006675,
    "involvement as driver",
    1000006703,
    "Dana Reyes",
  ),
  fact(
    2000008141,
    COLLISION,
    1000006676,
    "involvement as witness",
    1000006731,
    "Wren Alvarez",
  ),
];
const collisionFacts = [
  fact(
    2000008129,
    COLLISION,
    4800,
    "location in time",
    1000006736,
    "TheCollision - point in time",
  ),
  ...collisionCone,
];

// The burger assembly: a period, and a 4871 deadline that must not count.
const assemblyFacts = [
  fact(
    2000009999,
    ASSEMBLY,
    4871,
    "occurrence within period",
    1000009998,
    "deadline period",
  ),
  fact(
    2000002449,
    ASSEMBLY,
    4872,
    "occurrence during period",
    1000001702,
    "period·1781204880000",
  ),
];

describe("locationInTimeOf (#1226)", () => {
  it("takes the exact 4872 period, not a 4871 deadline beside it", () => {
    expect(locationInTimeOf(ASSEMBLY, assemblyFacts)).toEqual({
      uid: 1000001702,
      name: "period·1781204880000",
    });
  });

  it("falls back to the exact 4800 point", () => {
    expect(locationInTimeOf(COLLISION, collisionFacts)).toEqual({
      uid: 1000006736,
      name: "TheCollision - point in time",
    });
  });

  it("is null when the occurrence is somewhere else's period (self on the right)", () => {
    expect(locationInTimeOf(1000001702, assemblyFacts.slice(1))).toBeNull();
  });
});

describe("involvementsOf (#1226)", () => {
  it("lists what is involved with the fact's relation, leaving out the place", () => {
    expect(involvementsOf(COLLISION, collisionCone)).toEqual([
      {
        relation: { uid: 5644, name: "involvement as participant" },
        thing: { uid: 1000006706, name: "Reyes sedan" },
        factUid: 2000008060,
      },
      {
        relation: { uid: 1000006675, name: "involvement as driver" },
        thing: { uid: 1000006703, name: "Dana Reyes" },
        factUid: 2000008062,
      },
      {
        relation: { uid: 1000006676, name: "involvement as witness" },
        thing: { uid: 1000006731, name: "Wren Alvarez" },
        factUid: 2000008141,
      },
    ]);
  });

  it("counts each fact once and only with the occurrence on the left", () => {
    const rows = [
      collisionCone[1],
      collisionCone[1],
      fact(
        1,
        1000006706,
        5644,
        "involvement as participant",
        COLLISION,
        "TheCollision",
      ),
    ];
    expect(involvementsOf(COLLISION, rows)).toHaveLength(1);
  });
});

describe("OccurrenceIndividualReader.retrieveIndividualOccurrenceModel (#1226)", () => {
  it("reads one occurrence's time and involvements as named refs", async () => {
    const archivist = {
      getAllRelatedFacts: jest.fn().mockResolvedValue(collisionFacts),
      getRelatedFacts: jest.fn().mockResolvedValue(collisionCone),
    };
    const reader = new OccurrenceIndividualReader(
      {
        retrieveIndividualEntityModel: jest.fn().mockResolvedValue({
          uid: COLLISION,
          name: "TheCollision",
          nature: "individual",
          category: "anything",
          classifiers: [1000006705],
        }),
      } as unknown as EntityBaseService,
      {} as IndividualBaseService,
      archivist as unknown as ArchivistService,
    );

    const model = await reader.retrieveIndividualOccurrenceModel(COLLISION, [
      1,
    ]);

    expect(model).toMatchObject({
      uid: COLLISION,
      category: "occurrence",
      classifiers: [1000006705],
      location_in_time: {
        uid: 1000006736,
        name: "TheCollision - point in time",
      },
    });
    expect(model.involvements).toHaveLength(3);
    expect(archivist.getRelatedFacts).toHaveBeenCalledWith(COLLISION, 4767, [
      1,
    ]);
  });
});
