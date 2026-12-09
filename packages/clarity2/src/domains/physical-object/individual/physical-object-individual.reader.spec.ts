import {
  PhysicalObjectIndividualReader,
  connectedWith,
  currentOnes,
  describedIn,
  takesPartIn,
} from "./physical-object-individual.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { IndividualBaseService } from "../../../foundation/core/individual/individual-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import {
  devBook,
  devReadings,
} from "../../../foundation/core/entity/__tests__/dev-readings";
import { Uid } from "@relica/types";

const book = devBook();

const SF = "1000003765";
const MARC = "1000000081";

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

const INVOLVEMENT_CONE = new Set(["4767", "5644", "4761", "5083"]);
const ABOUT_CONE = new Set(["1273", "5046", "5870", "1000004332", "5586"]);

// San Francisco's rows on dev (#1229).
const sfFacts = [
  row(
    "2000002113",
    [SF, "San Francisco"],
    ["5138", "being located in a physical object"],
    ["2700848", "California"],
  ),
  row(
    "2000003331",
    [SF, "San Francisco"],
    ["1190", "is a part of"],
    ["2700848", "California"],
  ),
  row(
    "2000003335",
    [SF, "San Francisco"],
    ["1000004332", "is depicted in"],
    ["1000004378", "San Francisco skyline hero image"],
  ),
  row(
    "2000003849",
    [SF, "San Francisco"],
    ["1000004331", "having as landmark"],
    ["1000004612", "Golden Gate Bridge"],
  ),
  row(
    "2000007422",
    [SF, "San Francisco"],
    ["1727", "has aspect"],
    ["1000006414", "San Francisco - latitude"],
  ),
  row(
    "2000004000",
    [SF, "San Francisco"],
    ["5448", "is in state"],
    ["1000006384", "San Francisco - state"],
  ),
  row(
    "2000004001",
    [SF, "San Francisco"],
    ["5448", "is in state"],
    ["1000006549", "San Francisco - state"],
  ),
];

describe("the physical object's one-step helpers (#1229)", () => {
  it("finds what Marc-Philippe takes part in, leaving out places", () => {
    const facts = [
      row(
        "1",
        ["1000006938", "Heather Meeker Meeting 001"],
        ["5644", "involvement as participant"],
        [MARC, "Marc-Philippe"],
      ),
      row(
        "2",
        ["1000006997", "Fix Marc's oven"],
        ["4761", "involvement as performer"],
        [MARC, "Marc-Philippe"],
      ),
      row(
        "3",
        ["1000006709", "TheCollision"],
        ["5083", "involvement as place of occurrence"],
        [MARC, "Marc-Philippe"],
      ),
      // Marc on the left: not an involvement of his
      row("4", [MARC, "Marc-Philippe"], ["5644", "x"], ["9", "y"]),
    ];

    // read from Marc's end (#1248)
    expect(takesPartIn(MARC, facts, INVOLVEMENT_CONE, book)).toEqual([
      {
        relation: { uid: "5644", name: "is participant in" },
        thing: { uid: "1000006938", name: "Heather Meeker Meeting 001" },
        factUid: "1",
      },
      {
        relation: { uid: "4761", name: "is performer in" },
        thing: { uid: "1000006997", name: "Fix Marc's oven" },
        factUid: "2",
      },
    ]);
  });

  it("finds the information about it through the 1273 cone, depictions included", () => {
    expect(describedIn(SF, sfFacts, ABOUT_CONE, book)).toEqual([
      {
        relation: { uid: "1000004332", name: "is depicted in" },
        thing: { uid: "1000004378", name: "San Francisco skyline hero image" },
        factUid: "2000003335",
      },
    ]);
  });

  it("lists what it is connected with on either side, once each", () => {
    const facts = [
      row(
        "1",
        [MARC, "door"],
        ["1487", "is connected with"],
        ["2", "bathroom"],
      ),
      row("2", ["3", "hinge"], ["1487", "is connected with"], [MARC, "door"]),
      row(
        "3",
        ["2", "bathroom"],
        ["1487", "is connected with"],
        [MARC, "door"],
      ),
    ];
    expect(connectedWith(MARC, facts, book)).toEqual([
      { uid: "2", name: "bathroom" },
      { uid: "3", name: "hinge" },
    ]);
  });

  it("keeps one current state per kind, the latest", () => {
    const weather = { uid: "1000004334", name: "weather state" };
    const demographic = { uid: "1000004653", name: "demographic state" };
    const at = (uid: Uid, kind: any, since: number | null, ended = false) => ({
      state: { uid, name: "s" },
      ended,
      current: { state: { uid, name: "s" }, kind, since_ms: since },
    });

    expect(
      currentOnes([
        at("1", weather, 10, true),
        at("2", weather, 20),
        at("3", weather, 30),
        at("4", demographic, 5),
      ]).map((c) => c.state.uid),
    ).toEqual(["3", "4"]);
  });
});

describe("PhysicalObjectIndividualReader.retrieveIndividualPhysicalObjectModel (#1229)", () => {
  it("reads San Francisco's sections, its current state and the rest", async () => {
    // the first state changed into the second; the second is current
    const stateFacts: Record<Uid, any[]> = {
      "1000006384": [
        row(
          "9",
          ["1000006384", "s"],
          ["1199", "is changed into"],
          ["1000006549", "s"],
        ),
      ],
      "1000006549": [
        row(
          "9",
          ["1000006384", "s"],
          ["1199", "is changed into"],
          ["1000006549", "s"],
        ),
        row(
          "10",
          ["1000006549", "s"],
          ["4872", "occurs during"],
          ["1000006553", "period"],
        ),
      ],
    };
    const archivist = {
      ...devReadings(),
      getAllRelatedFacts: jest.fn(async (uid: Uid) =>
        uid === SF ? sfFacts : stateFacts[uid] ?? [],
      ),
      getConeUids: jest.fn(async (uid: Uid) =>
        uid === "4767"
          ? new Set(INVOLVEMENT_CONE)
          : uid === "1273"
            ? new Set(["1273", "5046", "5870", "1000004332"])
            : new Set([uid]),
      ),
      getClassifierRefs: jest
        .fn()
        .mockResolvedValue([{ uid: "1000004334", name: "weather state" }]),
    };
    const reader = new PhysicalObjectIndividualReader(
      {
        retrieveIndividualEntityModel: jest.fn().mockResolvedValue({
          uid: SF,
          name: "San Francisco",
          nature: "individual",
          category: "anything",
          classifiers: [{ uid: "700008", name: "kind 700008" }],
        }),
      } as unknown as EntityBaseService,
      {} as IndividualBaseService,
      archivist as unknown as ArchivistService,
      {
        enrichPeriodInTimeAspect: jest.fn().mockResolvedValue({
          start_point: { unix_time_ms: 1783913568635 },
        }),
      } as unknown as PeriodInTimeReader,
      null,
    );

    const model = await reader.retrieveIndividualPhysicalObjectModel(SF, ["1"]);
    expectReadModel(model);

    expect(model.category).toBe("physical-object");
    expect(model.part_of).toEqual([{ uid: "2700848", name: "California" }]);
    expect(model.located_in).toEqual([{ uid: "2700848", name: "California" }]);
    expect(model.current_states).toEqual([
      {
        state: { uid: "1000006549", name: "San Francisco - state" },
        kind: { uid: "1000004334", name: "weather state" },
        since_ms: 1783913568635,
      },
    ]);
    expect(model.states_total).toBe(2);
    expect(model.aspects.map((a: any) => a.uid)).toEqual(["1000006414"]);
    expect(model.described_in).toHaveLength(1);
    // the landmarks have no section of their own
    expect(model.other_relations.map((g: any) => g.relation.name)).toEqual([
      "having as landmark",
    ]);
  });
});
