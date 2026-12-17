import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { OccurrenceWriter } from "../definition/occurrence.writer";
import { OccurrenceValidator } from "../shared/occurrence.validator";
import { Uid } from "@relica/types";

// #1119: Clarity2 checks that Individual Occurrence gives the occurrence a
// name and at least one kind of occurrence; that its period is a period in
// time, or a new one with a start and an end after it; that its place is an
// individual physical object; that each involvement names an individual and
// a particular way of taking part (under 4767, not 4767 itself and not the
// place 5083, which has its own field); and that its parts, wholes,
// previous and next are individual occurrences. The verdict travels with
// the preview, and the form keeps Submit shut on it.

type Payload = PayloadOf<"individual-occurrence">;

const ASPECT = "790229";
const INVOLVEMENT = "4767";
const MEETING = "1000000022";
const PERIOD = "1000006388";
const SQUARE = "1000004360";
const MARC = "1000000081";
const TUESDAY = "1000003807";
const STANDUP = "1000003812";
const PATTY = "1000001681";
const NOTE = "1000000117";
const PARTICIPANT = "5644";
const PLACE = "5083";
const BLUE = "551599";
const COLOUR = "550003";
const MOBILE_PHONE = "1000000001";
const START = 1791309600000;
const END = 1791320400000;

const KIND = "kind";
const INDIVIDUAL = "individual";
const VALUE = "qualification";
// name, nature, category, ancestors, classifiers
const ENTITIES: Record<Uid, [string, string, string, Uid[], Uid[]]> = {
  [MEETING]: ["meeting", KIND, "occurrence", ["193671"], []],
  [PERIOD]: ["period·1783900128217", INDIVIDUAL, "aspect", [], ["2064"]],
  2064: ["period in time", KIND, "aspect", [ASPECT], []],
  [SQUARE]: [
    "Jack London Square",
    INDIVIDUAL,
    "physical-object",
    [],
    ["700117"],
  ],
  "700117": ["public square", KIND, "physical-object", ["730044"], []],
  [MARC]: ["Marc-Philippe", INDIVIDUAL, "physical-object", [], ["990007"]],
  "990007": ["man", KIND, "physical-object", ["730044"], []],
  [TUESDAY]: ["TheTuesday", INDIVIDUAL, "occurrence", [], ["193671"]],
  [STANDUP]: ["StandupMeeting", INDIVIDUAL, "occurrence", [], [MEETING]],
  [PATTY]: [
    "ThePatty - burger cooking",
    INDIVIDUAL,
    "occurrence",
    [],
    ["193671"],
  ],
  [NOTE]: ["a note", INDIVIDUAL, "information", [], ["970002"]],
  [PARTICIPANT]: [
    "involvement as participant",
    KIND,
    "relation",
    [INVOLVEMENT, "2850"],
    [],
  ],
  "4761": [
    "involvement as performer",
    KIND,
    "relation",
    ["5687", INVOLVEMENT, "2850"],
    [],
  ],
  [INVOLVEMENT]: [
    "involvement in an occurrence",
    KIND,
    "relation",
    ["2850"],
    [],
  ],
  [PLACE]: [
    "involvement as place of occurrence",
    KIND,
    "relation",
    [INVOLVEMENT, "2850"],
    [],
  ],
  "1190": [
    "assembly relation of a part in a whole individual physical object",
    KIND,
    "relation",
    ["4662", "2850"],
    [],
  ],
  [BLUE]: ["blue", VALUE, "aspect", [], []],
  [COLOUR]: ["colour", KIND, "aspect", [ASPECT], []],
  [MOBILE_PHONE]: ["mobile phone", KIND, "physical-object", ["730044"], []],
  "4729": ["relator", KIND, "role", ["160170", ASPECT], []],
};

const payload: Payload = {
  modelType: "individual-occurrence",
  uid: "1",
  name: "Tuesday jam session",
  nature: "individual",
  category: "occurrence",
  kinds: [MEETING],
  description: "An evening of music at the square",
  alt_names: { synonyms: ["jam"], abbrevs: [], codes: [] },
  period: { mode: "new", start: START, end: END },
  place: SQUARE,
  involvements: [{ entity: MARC, relation: PARTICIPANT }],
  parts: [],
  wholes: [TUESDAY],
  previous: [STANDUP],
  next: [],
  meta: { collection: { uid: "1000006985", name: "benson's Facts" } },
};

const calls: string[] = [];
const writer = (timeKind: Uid | null = "1000000023") =>
  new OccurrenceWriter(
    new OccurrenceValidator(),
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
        uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: ENTITIES[uid][0] }],
        })),
      ),
    } as any),
    {
      getEntitiesMetadata: jest.fn(async (uids: Uid[]) => {
        calls.push(`metadata ${uids}`);
        return new Map(
          uids.map((uid) => [
            uid,
            { nature: ENTITIES[uid][1], category: ENTITIES[uid][2] },
          ]),
        );
      }),
      getAncestors: jest.fn(async (uid: Uid) => {
        calls.push(`ancestors ${uid}`);
        return ENTITIES[uid][3];
      }),
      getClassifiers: jest.fn(async (uid: Uid) => {
        calls.push(`classifiers ${uid}`);
        return ENTITIES[uid][4];
      }),
      findSubtypeByName: jest.fn(async () => {
        calls.push("time kind");
        return timeKind;
      }),
    } as any,
  );

const check = (p: Partial<Payload>, timeKind?: Uid | null) =>
  writer(timeKind).checkModel(
    { ...payload, ...p },
    { visibleCollections: ["1000006985"] },
  );

const errorsOf = async (p: Partial<Payload>, timeKind?: Uid | null) =>
  (await check(p, timeKind)).errors;

describe("occurrence validator: Individual Occurrence checks", () => {
  it("passes the sample", async () => {
    expect(await check({})).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("passes an occurrence with only a name and a kind", async () => {
    expect(
      await check({
        description: "",
        alt_names: { synonyms: [], abbrevs: [], codes: [] },
        period: { mode: "none" },
        place: null,
        involvements: [],
        wholes: [],
        previous: [],
      }),
    ).toMatchObject({ valid: true });
  });

  it("asks for a name and a kind", async () => {
    expect(await errorsOf({ name: " ", kinds: [null] })).toEqual([
      "Give the occurrence a name.",
      "Pick what kind of occurrence it is.",
    ]);
  });

  it.each([
    [
      STANDUP,
      "StandupMeeting is an individual, not a kind; pick what kind of thing it is.",
    ],
    [BLUE, "blue is a value, not a kind of occurrence."],
    [COLOUR, "colour is a kind of aspect, not a kind of occurrence."],
    ["4729", "relator is a role, not a kind of occurrence."],
    [
      MOBILE_PHONE,
      "mobile phone is a kind of physical object, not a kind of occurrence.",
    ],
  ])("refuses %s as a kind", async (kind, error) => {
    expect(await errorsOf({ kinds: [kind] })).toEqual([error]);
  });

  it("refuses a kind picked twice", async () => {
    expect(await errorsOf({ kinds: [MEETING, MEETING] })).toEqual([
      "meeting is picked twice as a kind.",
    ]);
  });

  it("accepts a picked period in time, and checks its kinds", async () => {
    calls.length = 0;
    expect(
      await check({ period: { mode: "existing", period: PERIOD } }),
    ).toMatchObject({ valid: true });
    expect(calls).toContain(`classifiers ${PERIOD}`);
    expect(calls).not.toContain("time kind");
  });

  it.each([
    [null, "Pick the period it occurs during, or choose none."],
    [
      "2064",
      "Period: period in time is a kind, not an individual; pick a period itself.",
    ],
    [SQUARE, "Period: Jack London Square is not a period in time."],
    [BLUE, "Period: blue is a value, not an individual."],
  ])("refuses %s as a picked period", async (period, error) => {
    expect(await errorsOf({ period: { mode: "existing", period } })).toEqual([
      error,
    ]);
  });

  it.each([
    [null, END, ["Give the period's start time."]],
    [END, START, ["The period's end time must come after its start time."]],
    [START, START, ["The period's end time must come after its start time."]],
    [1.5, null, ["The period's start time is not a time."]],
    [START, null, []],
  ])("checks a new period from %s to %s", async (start, end, errors) => {
    expect(await errorsOf({ period: { mode: "new", start, end } })).toEqual(
      errors,
    );
  });

  it("refuses a new period when the time kind isn't visible", async () => {
    expect(await errorsOf({}, null)).toEqual([
      'No kind "time in milliseconds" is visible to you, so a new period can\'t be made; pick an existing one.',
    ]);
  });

  it.each([
    [
      "700117",
      "Place: public square is a kind, not an individual; pick a physical object itself.",
    ],
    [TUESDAY, "Place: TheTuesday is not a physical object."],
  ])("refuses %s as the place", async (place, error) => {
    expect(await errorsOf({ place })).toEqual([error]);
  });

  it("takes any individual as involved, even information", async () => {
    expect(
      await check({
        involvements: [
          { entity: NOTE, relation: "4761" },
          { entity: TUESDAY, relation: PARTICIPANT },
        ],
      }),
    ).toMatchObject({ valid: true });
  });

  it("refuses involvements without an individual or a way of taking part", async () => {
    expect(
      await errorsOf({
        involvements: [
          { entity: null, relation: null },
          { entity: "990007", relation: PARTICIPANT },
          { entity: BLUE, relation: PARTICIPANT },
          { entity: MARC, relation: INVOLVEMENT },
          { entity: MARC, relation: PLACE },
          { entity: MARC, relation: "1190" },
        ],
      }),
    ).toEqual([
      "Involvement 1: pick what is involved.",
      "Involvement 1: pick how it takes part (e.g. participant).",
      "Involvement 2: man is a kind, not an individual; pick an individual itself.",
      "Involvement 3: blue is a value, not an individual.",
      "Involvement 4: pick a particular way of taking part (participant, performer…), not involvement in an occurrence itself.",
      "Involvement 5: give the place in the Place field, not here.",
      "Involvement 6: assembly relation of a part in a whole individual physical object is not a way of taking part in an occurrence.",
    ]);
  });

  it("refuses the same involvement twice", async () => {
    expect(
      await errorsOf({
        involvements: [
          { entity: MARC, relation: PARTICIPANT },
          { entity: MARC, relation: PARTICIPANT },
          { entity: MARC, relation: "4761" },
        ],
      }),
    ).toEqual([
      "Marc-Philippe is listed twice with involvement as participant.",
    ]);
  });

  it("checks parts, wholes, previous and next", async () => {
    expect(
      await errorsOf({
        parts: [null, MEETING],
        wholes: [SQUARE],
        previous: [STANDUP, STANDUP],
        next: [PATTY],
      }),
    ).toEqual([
      "Part 1: pick the occurrence, or remove the row.",
      "Part 2: meeting is a kind, not an individual; pick an occurrence itself.",
      "Whole 1: Jack London Square is not an occurrence.",
      "StandupMeeting is picked twice as previous.",
    ]);
  });

  it("refuses an occurrence both a part and a whole, or both before and after", async () => {
    expect(
      await errorsOf({
        parts: [TUESDAY],
        wholes: [TUESDAY],
        previous: [PATTY],
        next: [PATTY],
      }),
    ).toEqual([
      "TheTuesday can't be both a part and a whole of it.",
      "ThePatty - burger cooking can't come both before and after it.",
    ]);
  });

  it("looks the picks up in one metadata call", async () => {
    calls.length = 0;
    await check({});
    expect(calls.filter((c) => c.startsWith("metadata"))).toHaveLength(1);
    expect(calls).toEqual(
      expect.arrayContaining([`ancestors ${PARTICIPANT}`, "time kind"]),
    );
  });

  it("refuses an untagged individual", async () => {
    const { modelType, ...untagged } = payload;
    expect(
      await writer().checkModel(untagged as any, {
        visibleCollections: ["1000006985"],
      }),
    ).toMatchObject({ valid: false });
  });
});
