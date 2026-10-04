import {
  OccurrenceReader,
  involvementsByDefinition,
} from "./occurrence.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";

const KIND = 193700; // a kind of occurrence

const row = (
  factUid: number,
  lh: [number, string],
  rel: [number, string],
  rh: [number, string],
) => ({
  fact_uid: factUid,
  lh_object_uid: lh[0],
  lh_object_name: lh[1],
  rel_type_uid: rel[0],
  rel_type_name: rel[1],
  rh_object_uid: rh[0],
  rh_object_name: rh[1],
});

describe("involvementsByDefinition (#1230)", () => {
  it("takes the 4648 cone's facts with the kind on the left, with their stored phrase", () => {
    const facts = [
      row(
        2,
        [KIND, "charging a battery"],
        [5530, "is by definition concerning a"],
        [550500, "battery"],
      ),
      row(
        1,
        [KIND, "charging a battery"],
        [4783, "can have as input a"],
        [550501, "electricity"],
      ),
      // the kind on the right: not this reader's (thing-first lab facts, #1146)
      row(
        3,
        [550502, "charge"],
        [5795, "is by definition an output of a"],
        [KIND, "charging a battery"],
      ),
    ];

    expect(involvementsByDefinition(KIND, facts)).toEqual([
      {
        relation: { uid: 4783, name: "can have as input a" },
        thing: { uid: 550501, name: "electricity" },
        factUid: 1,
      },
      {
        relation: { uid: 5530, name: "is by definition concerning a" },
        thing: { uid: 550500, name: "battery" },
        factUid: 2,
      },
    ]);
  });
});

describe("OccurrenceReader.retrieveKindOfOccurrenceModel (#1230)", () => {
  it("adds its defining aspects, involvements by definition and the information about it", async () => {
    const archivist = {
      getAncestors: jest.fn().mockResolvedValue([193671, 730000]),
      getCoreSample: jest.fn().mockResolvedValue([]),
      getRelatedFacts: jest.fn(async (uid: number, rel: number) =>
        rel === 4648
          ? [
              row(
                1,
                [KIND, "incident"],
                [4650, "can have as performer a"],
                [990100, "person"],
              ),
            ]
          : [],
      ),
      getAllRelatedFacts: jest.fn().mockResolvedValue([
        // information first, as the library stores 5620 (lore)
        row(
          5,
          [990200, "incident report"],
          [5620, "is by definition information about a"],
          [KIND, "incident"],
        ),
      ]),
    };
    const reader = new OccurrenceReader(
      {
        retrieveKindOfEntityModel: jest.fn().mockResolvedValue({
          uid: KIND,
          name: "incident",
          nature: "kind",
          category: "anything",
          definitions: [],
          supertypes: [{ uid: 193671, name: "kind 193671" }],
        }),
      } as unknown as EntityBaseService,
      archivist as unknown as ArchivistService,
    );

    const model = await reader.retrieveKindOfOccurrenceModel(KIND, [1]);
    expectReadModel(model);

    expect(model).toMatchObject({
      uid: KIND,
      category: "occurrence",
      definitive_kinds_of_aspects: [],
      involvements_by_definition: [
        {
          relation: { uid: 4650, name: "can have as performer a" },
          thing: { uid: 990100, name: "person" },
          factUid: 1,
        },
      ],
      information_about: [{ uid: 990200, name: "incident report" }],
    });
    expect(archivist.getRelatedFacts).toHaveBeenCalledWith(KIND, 4648, [1]);
  });
});
