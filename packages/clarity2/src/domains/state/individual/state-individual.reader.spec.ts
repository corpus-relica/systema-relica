import { Test, TestingModule } from "@nestjs/testing";
import {
  StateIndividualReader,
  aspectRefsOf,
  causeOf,
  nextStateOf,
  periodRefOf,
  previousStateOf,
  stateAspect,
  stateOf,
} from "./state-individual.reader";
import { EntityBaseService } from "../../../foundation/core/entity/entity-base.service";
import { ArchivistService } from "../../../foundation/core/archivist/archivist.service";
import { PeriodInTimeReader } from "../../../foundation/primitives/instancing/period-in-time/period-in-time.reader";
import { expectReadModel } from "../../../types/__tests__/expect-read-model";
import { devReadings } from "../../../foundation/core/entity/__tests__/dev-readings";
import { Uid } from "@relica/types";

const fact = (
  factUid: Uid,
  lh: [Uid, string],
  rel: Uid,
  rh: [Uid, string],
) => ({
  fact_uid: factUid,
  lh_object_uid: lh[0],
  lh_object_name: lh[1],
  rel_type_uid: rel,
  rh_object_uid: rh[0],
  rh_object_name: rh[1],
});

// "San Francisco - state" 1000006384 on dev, as GET_ALL_RELATED answers it.
const SF = "1000006384";
const sfState: [Uid, string] = [SF, "San Francisco - state"];
const sfFacts = [
  fact(
    "1",
    ["1000006385", "San Francisco - state - weather change"],
    "4671",
    sfState,
  ),
  fact("2", sfState, "1225", ["1000004334", "weather state"]),
  fact("3", ["1000003765", "San Francisco"], "5448", sfState),
  fact("4", ["1000006331", "San Francisco - state"], "1199", sfState),
  fact("5", sfState, "4872", ["1000006388", "period·1783900128217"]),
  fact("6", sfState, "1199", ["1000006549", "San Francisco - state"]),
  fact(
    "7",
    ["1000006550", "San Francisco - state - weather change"],
    "4672",
    sfState,
  ),
  fact("8", sfState, "1727", [
    "1000006389",
    "San Francisco - state-sky condition",
  ]),
  fact("9", sfState, "1727", [
    "1000006390",
    "San Francisco - state-temperature",
  ]),
];

// Each aspect's own facts: its kind and its value.
const SKY = "1000006389";
const TEMPERATURE = "1000006390";
const aspectFacts: Record<Uid, any[]> = {
  [SKY]: [
    fact("101", [SKY, "San Francisco - state-sky condition"], "1225", [
      "1000004340",
      "sky condition",
    ]),
    fact("102", [SKY, "San Francisco - state-sky condition"], "5020", [
      "1000004350",
      "overcast",
    ]),
  ],
  [TEMPERATURE]: [
    fact("103", [TEMPERATURE, "San Francisco - state-temperature"], "1225", [
      "1000004341",
      "temperature",
    ]),
    {
      ...fact(
        "104",
        [TEMPERATURE, "San Francisco - state-temperature"],
        "5025",
        ["1000006397", "70.6"],
      ),
      uom_uid: "1000004360",
      uom_name: "degree Fahrenheit",
    },
  ],
};

describe("state individual helpers (#1155)", () => {
  it("reads the thing in the state, its period, neighbours and causes", () => {
    expect(stateOf(SF, sfFacts)).toEqual([
      { uid: "1000003765", name: "San Francisco" },
    ]);
    expect(periodRefOf(SF, sfFacts)).toEqual({
      uid: "1000006388",
      name: "period·1783900128217",
    });
    expect(previousStateOf(SF, sfFacts)).toEqual({
      uid: "1000006331",
      name: "San Francisco - state",
    });
    expect(nextStateOf(SF, sfFacts)).toEqual({
      uid: "1000006549",
      name: "San Francisco - state",
    });
    expect(causeOf(SF, sfFacts, "4671")).toEqual({
      uid: "1000006385",
      name: "San Francisco - state - weather change",
    });
    expect(causeOf(SF, sfFacts, "4672")).toEqual({
      uid: "1000006550",
      name: "San Francisco - state - weather change",
    });
  });

  it("answers nothing for a state that belongs to nothing ('Be fit')", () => {
    const beFit = [
      fact("9", ["1000006931", "Be fit"], "1225", ["1000007016", "fit"]),
    ];

    expect(stateOf("1000006931", beFit)).toEqual([]);
    expect(periodRefOf("1000006931", beFit)).toBeNull();
    expect(previousStateOf("1000006931", beFit)).toBeNull();
    expect(nextStateOf("1000006931", beFit)).toBeNull();
    expect(causeOf("1000006931", beFit, "4671")).toBeNull();
  });

  it("reads 'is changed into' as the same change (SHRDLU)", () => {
    const shrdlu = [
      {
        ...fact("2000000382", ["1000000171", "st-001-block-001"], "1199", [
          "1000000175",
          "st-002-block-001",
        ]),
        rel_type_name: "is changed into",
      },
    ];

    expect(nextStateOf("1000000171", shrdlu)?.uid).toBe("1000000175");
    expect(previousStateOf("1000000175", shrdlu)?.uid).toBe("1000000171");
  });

  it("takes only exact 4872 as the period, not a subtype", () => {
    const facts = [
      fact("11", sfState, "5082", ["42", "an expected period"]),
      fact("12", sfState, "4872", ["43", "period·1"]),
    ];

    expect(periodRefOf(SF, facts)?.uid).toBe("43");
  });

  it("lists the state's aspects with their kind and value", () => {
    expect(aspectRefsOf(SF, sfFacts).map((a) => a.uid)).toEqual([
      SKY,
      TEMPERATURE,
    ]);
    expect(
      stateAspect(
        { uid: TEMPERATURE, name: "San Francisco - state-temperature" },
        aspectFacts[TEMPERATURE],
      ),
    ).toEqual({
      uid: TEMPERATURE,
      name: "San Francisco - state-temperature",
      classifier: { uid: "1000004341", name: "temperature" },
      value: {
        uid: "1000006397",
        name: "70.6",
        kind: "number",
        unit: { uid: "1000004360", name: "degree Fahrenheit" },
      },
    });
  });

  it("gives an aspect with no kind or value nulls, not an error", () => {
    expect(stateAspect({ uid: "7", name: "bare" }, [])).toEqual({
      uid: "7",
      name: "bare",
      classifier: null,
      value: null,
    });
  });

  it("takes only exact 1727 as an aspect: a period is not one", () => {
    const facts = [
      fact("31", sfState, "4872", ["43", "period·1"]),
      fact("32", sfState, "1727", [SKY, "sky"]),
    ];

    expect(aspectRefsOf(SF, facts).map((a) => a.uid)).toEqual([SKY]);
  });

  it("lists a thing once, however many facts say it is in the state", () => {
    const facts = [
      fact("21", ["1000003765", "San Francisco"], "5448", sfState),
      fact("22", ["1000003765", "San Francisco"], "5448", sfState),
    ];

    expect(stateOf(SF, facts)).toHaveLength(1);
  });
});

describe("StateIndividualReader (#1155)", () => {
  let reader: StateIndividualReader;
  let archivistService: {
    getAllRelatedFacts: jest.Mock;
  };
  let periodInTimeReader: { enrichPeriodInTimeAspect: jest.Mock };

  // Each period's points, in ms; the current period has no end.
  const periods: Record<Uid, [number, number | undefined]> = {
    "1000006388": [1783900128217, 1783928028217],
    "1000006330": [1783872228217, 1783900128217],
    "1000006548": [1783928028217, undefined],
  };

  beforeEach(async () => {
    // The neighbours' own 4872 facts (state > 4872 > period), read with
    // their other facts, both sides (#1248).
    const neighbourPeriod: Record<Uid, Uid> = {
      "1000006331": "1000006330",
      "1000006549": "1000006548",
    };
    archivistService = {
      ...devReadings(),
      getAllRelatedFacts: jest.fn(async (uid: Uid) =>
        uid === SF
          ? sfFacts
          : neighbourPeriod[uid]
            ? [
                fact("30", [uid, "San Francisco - state"], "4872", [
                  neighbourPeriod[uid],
                  "p",
                ]),
              ]
            : aspectFacts[uid] ?? [],
      ),
    };
    periodInTimeReader = {
      enrichPeriodInTimeAspect: jest.fn(async ({ uid }) => {
        const [start, end] = periods[uid] ?? [];
        return {
          uid,
          start_point:
            start === undefined
              ? undefined
              : { uid: "1", timestamp: "", unix_time_ms: start },
          end_point:
            end === undefined
              ? undefined
              : { uid: "2", timestamp: "", unix_time_ms: end },
          duration_ms:
            start !== undefined && end !== undefined ? end - start : undefined,
        };
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StateIndividualReader,
        {
          provide: EntityBaseService,
          useValue: {
            retrieveIndividualEntityModel: jest.fn().mockResolvedValue({
              uid: SF,
              name: "San Francisco - state",
              nature: "individual",
              category: "anything",
              classifiers: [{ uid: "1000004334", name: "kind 1000004334" }],
            }),
          },
        },
        { provide: ArchivistService, useValue: archivistService },
        { provide: PeriodInTimeReader, useValue: periodInTimeReader },
      ],
    }).compile();

    reader = module.get(StateIndividualReader);
  });

  it("gives the whole state model, neighbours with their periods", async () => {
    const model = await reader.retrieveIndividualStateModel(SF, ["1"]);
    expectReadModel(model);

    expect(model).toEqual({
      uid: SF,
      name: "San Francisco - state",
      nature: "individual",
      category: "state",
      classifiers: [{ uid: "1000004334", name: "kind 1000004334" }],
      state_of: [{ uid: "1000003765", name: "San Francisco" }],
      period: {
        uid: "1000006388",
        name: "period·1783900128217",
        start_ms: 1783900128217,
        end_ms: 1783928028217,
        duration_ms: 27900000,
      },
      previous_state: {
        uid: "1000006331",
        name: "San Francisco - state",
        period: {
          uid: "1000006330",
          name: "p",
          start_ms: 1783872228217,
          end_ms: 1783900128217,
          duration_ms: 27900000,
        },
      },
      next_state: {
        uid: "1000006549",
        name: "San Francisco - state",
        period: {
          uid: "1000006548",
          name: "p",
          start_ms: 1783928028217,
          end_ms: null,
          duration_ms: null,
        },
      },
      began_by: {
        uid: "1000006385",
        name: "San Francisco - state - weather change",
      },
      ended_by: {
        uid: "1000006550",
        name: "San Francisco - state - weather change",
      },
      aspects: [
        {
          uid: SKY,
          name: "San Francisco - state-sky condition",
          classifier: { uid: "1000004340", name: "sky condition" },
          value: {
            uid: "1000004350",
            name: "overcast",
            kind: "quality",
            unit: null,
          },
        },
        {
          uid: TEMPERATURE,
          name: "San Francisco - state-temperature",
          classifier: { uid: "1000004341", name: "temperature" },
          value: {
            uid: "1000006397",
            name: "70.6",
            kind: "number",
            unit: { uid: "1000004360", name: "degree Fahrenheit" },
          },
        },
      ],
      other_relations: [],
    });
    expect(archivistService.getAllRelatedFacts).toHaveBeenCalledWith(SF, ["1"]);
    expect(archivistService.getAllRelatedFacts).toHaveBeenCalledWith(
      "1000006331",
      ["1"],
    );
  });

  it("gives null neighbours and period for a state with none", async () => {
    archivistService.getAllRelatedFacts.mockImplementation(async () => [
      fact("2", sfState, "1225", ["1000004334", "weather state"]),
    ]);

    const model = await reader.retrieveIndividualStateModel(SF, ["1"]);
    expectReadModel(model);

    expect(model).toMatchObject({
      state_of: [],
      period: null,
      previous_state: null,
      next_state: null,
      began_by: null,
      ended_by: null,
      aspects: [],
    });
    expect(periodInTimeReader.enrichPeriodInTimeAspect).not.toHaveBeenCalled();
  });
});
