import {
  OccurrenceReader,
  involvementsByDefinition,
} from "./occurrence.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import {
  devBook,
  devReadings,
} from "../../../foundation/core/entity/__tests__/dev-readings";
import { Uid } from "@relica/types";

const CONE_4648 = new Set(["4648", "4650", "4783", "5530", "5795"]);

const KIND = "193700"; // a kind of occurrence

const row = (
  factUid: Uid,
  lh: [Uid, string],
  rel: [Uid, string],
  rh: [Uid, string],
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
  it("takes the 4648 cone's facts with the kind as role 1, read from its end (#1248)", () => {
    const facts = [
      row(
        "2",
        [KIND, "charging a battery"],
        ["5530", "is by definition concerning a"],
        ["550500", "battery"],
      ),
      row(
        "1",
        [KIND, "charging a battery"],
        ["4783", "can have as input a"],
        ["550501", "electricity"],
      ),
      // stored thing first (the Minecraft lab's, #1146): 5795's tags are
      // swapped, so the kind is still its role 1 (#1248)
      row(
        "3",
        ["550502", "charge"],
        ["5795", "is by definition an output of a"],
        [KIND, "charging a battery"],
      ),
    ];

    expect(involvementsByDefinition(KIND, facts, CONE_4648, devBook())).toEqual(
      [
        {
          relation: { uid: "4783", name: "can have as input a" },
          thing: { uid: "550501", name: "electricity" },
          factUid: "1",
        },
        {
          relation: { uid: "5530", name: "is by definition concerning a" },
          thing: { uid: "550500", name: "battery" },
          factUid: "2",
        },
        {
          relation: { uid: "5795", name: "has by definition as output a" },
          thing: { uid: "550502", name: "charge" },
          factUid: "3",
        },
      ],
    );
  });
});

describe("OccurrenceReader.retrieveKindOfOccurrenceModel (#1230)", () => {
  it("adds its defining aspects, involvements by definition and the information about it", async () => {
    const archivist = {
      ...devReadings(),
      getAncestors: jest.fn().mockResolvedValue(["193671", "730000"]),
      getCoreSample: jest.fn().mockResolvedValue([]),
      getConeUids: jest.fn(async (uid: Uid) =>
        uid === "4648" ? new Set(CONE_4648) : new Set([uid]),
      ),
      getAllRelatedFacts: jest.fn().mockResolvedValue([
        row(
          "1",
          [KIND, "incident"],
          ["4650", "can have as performer a"],
          ["990100", "person"],
        ),
        // information first, as the library stores 5620 (lore)
        row(
          "5",
          ["990200", "incident report"],
          ["5620", "is by definition information about a"],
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
          supertypes: [{ uid: "193671", name: "kind 193671" }],
        }),
      } as unknown as EntityBaseService,
      archivist as unknown as ArchivistService,
    );

    const model = await reader.retrieveKindOfOccurrenceModel(KIND, ["1"]);
    expectReadModel(model);

    expect(model).toMatchObject({
      uid: KIND,
      category: "occurrence",
      definitive_kinds_of_aspects: [],
      involvements_by_definition: [
        {
          relation: { uid: "4650", name: "can have as performer a" },
          thing: { uid: "990100", name: "person" },
          factUid: "1",
        },
      ],
      information_about: [{ uid: "990200", name: "incident report" }],
    });
    expect(archivist.getConeUids).toHaveBeenCalledWith("4648", ["1"]);
    expect(model.other_relations).toEqual([]);
  });

  it("shows a defining aspect stored aspect first, not under Other relations (#1251)", async () => {
    // decommissioning date > "is by definition an intrinsic aspect of a" >
    // decommissioning (fact 1850424): the core sample now finds it.
    const DECOMMISSIONING = "194302";
    const fact = row(
      "1850424",
      ["850052", "decommissioning date"],
      ["5738", "is by definition an intrinsic aspect of a"],
      [DECOMMISSIONING, "decommissioning"],
    );
    const archivist = {
      ...devReadings(),
      getAncestors: jest.fn().mockResolvedValue(["193437", "193671", "730000"]),
      getCoreSample: jest.fn(async (_uid: Uid, rel: Uid) =>
        rel === "5738" ? [fact] : [],
      ),
      getConeUids: jest.fn(async (uid: Uid) =>
        uid === "4648" ? new Set(CONE_4648) : new Set([uid]),
      ),
      getAllRelatedFacts: jest.fn(async (uid: Uid) =>
        uid === DECOMMISSIONING ? [fact] : [],
      ),
    };
    const reader = new OccurrenceReader(
      {
        retrieveKindOfEntityModel: jest.fn().mockResolvedValue({
          uid: DECOMMISSIONING,
          name: "decommissioning",
          nature: "kind",
          category: "anything",
          definitions: [],
          supertypes: [{ uid: "193437", name: "activity" }],
        }),
      } as unknown as EntityBaseService,
      archivist as unknown as ArchivistService,
    );

    const model = await reader.retrieveKindOfOccurrenceModel(DECOMMISSIONING, [
      "1",
    ]);
    expectReadModel(model);

    expect(model.definitive_kinds_of_aspects).toEqual([
      {
        uid: "850052",
        name: "decommissioning date",
        grantedBy: { uid: DECOMMISSIONING, name: "decommissioning" },
        own: true,
        factUid: "1850424",
        value: null,
      },
    ]);
    expect(model.other_relations).toEqual([]);
  });
});
