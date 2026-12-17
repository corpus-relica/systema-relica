import { howToWriteNumber } from "@relica/types";
import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { PhysicalObjectWriter } from "../definition/physical-object.writer";
import { PhysicalObjectValidator } from "../shared/physical-object.validator";
import { Uid } from "@relica/types";

// #1117: Clarity2 checks that Individual Physical Object gives the object a
// name and at least one kind of physical object, that each aspect row is
// what Individual Aspect accepts (#1118; this object is the owner), that
// each involvement names an occurrence and a particular way of taking part
// (under 4767, not 4767 itself and not the place of occurrence 5083), and
// that each whole is an individual physical object. The verdict travels
// with the preview, and the form keeps Submit shut on it.

type Payload = PayloadOf<"individual-physical-object">;

const ASPECT = "790229";
const INVOLVEMENT = "4767";
const MOBILE_PHONE = "1000000001";
const COLOUR = "550003";
const BLUE = "551599";
const MASS = "550020";
const KG = "570039";
const CHAT = "1000000086";
const MEETING = "1000000130";
const PARTICIPANT = "5644";
const PLACE = "5083";
const DESK_SET = "1000000500";
const MARCS_PHONE = "1000000099";

const KIND = "kind";
const INDIVIDUAL = "individual";
const VALUE = "qualification";
// name, nature, category, ancestors, kinds it is a value of, its values
const ENTITIES: Record<
  number,
  [string, string, string, Uid[], Uid[], string[]]
> = {
  [MOBILE_PHONE]: ["mobile phone", KIND, "physical-object", ["730044"], [], []],
  [COLOUR]: ["colour", KIND, "aspect", [ASPECT], [], ["blue"]],
  [BLUE]: ["blue", VALUE, "aspect", [], [COLOUR], []],
  [MASS]: ["mass", KIND, "aspect", [ASPECT], [], []],
  [KG]: ["kg", VALUE, "aspect", ["570651", "1733"], ["570651"], []],
  [CHAT]: ["Phone chat, catchup", INDIVIDUAL, "occurrence", [], [], []],
  [MEETING]: ["meeting", KIND, "occurrence", ["193671"], [], []],
  [PARTICIPANT]: [
    "involvement as participant",
    KIND,
    "relation",
    [INVOLVEMENT, "2850"],
    [],
    [],
  ],
  "4761": [
    "involvement as performer",
    KIND,
    "relation",
    ["5687", INVOLVEMENT, "2850"],
    [],
    [],
  ],
  [INVOLVEMENT]: [
    "involvement in an occurrence",
    KIND,
    "relation",
    ["2850"],
    [],
    [],
  ],
  [PLACE]: [
    "involvement as place of occurrence",
    KIND,
    "relation",
    [INVOLVEMENT, "2850"],
    [],
    [],
  ],
  "1190": [
    "assembly relation of a part in a whole individual physical object",
    KIND,
    "relation",
    ["4662", "2850"],
    [],
    [],
  ],
  [DESK_SET]: ["Zephyr's desk set", INDIVIDUAL, "physical-object", [], [], []],
  [MARCS_PHONE]: ["Marc's phone", INDIVIDUAL, "physical-object", [], [], []],
  "670024": ["car", KIND, "physical-object", ["730044"], [], []],
  "4729": ["relator", KIND, "role", ["160170", ASPECT], [], []],
  "970035": ["API standard", KIND, "information", ["970002", ASPECT], [], []],
};

const payload: Payload = {
  modelType: "individual-physical-object",
  uid: "1",
  name: "Zephyr's phone",
  nature: "individual",
  category: "physical-object",
  kinds: [MOBILE_PHONE],
  description: "Zephyr's everyday phone",
  alt_names: { synonyms: ["Z-phone"], abbrevs: [], codes: [] },
  aspects: [
    {
      name: "Zephyr's phone-colour",
      kind: COLOUR,
      value: { mode: "quality", quality: BLUE, newQuality: null },
    },
    {
      name: "Zephyr's phone-mass",
      kind: MASS,
      value: { mode: "number", number: "0.19", unit: KG },
    },
  ],
  involvements: [{ occurrence: CHAT, relation: PARTICIPANT }],
  wholes: [DESK_SET],
  meta: { collection: { uid: "1000006985", name: "benson's Facts" } },
};

const calls: string[] = [];
const writer = () =>
  new PhysicalObjectWriter(
    new PhysicalObjectValidator(),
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
      getValueKinds: jest.fn(async (uid: Uid) => ENTITIES[uid][4]),
      getQualificationNames: jest.fn(async (uid: Uid) => ENTITIES[uid][5]),
    } as any,
  );

const check = (p: Partial<Payload>) =>
  writer().checkModel(
    { ...payload, ...p },
    {
      visibleCollections: ["1000006985"],
    },
  );

const errorsOf = async (p: Partial<Payload>) => (await check(p)).errors;

describe("physical object validator: Individual Physical Object checks", () => {
  it("passes the sample", async () => {
    expect(await check({})).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("passes an object with only a name and a kind", async () => {
    expect(
      await check({
        description: "",
        alt_names: { synonyms: [], abbrevs: [], codes: [] },
        aspects: [],
        involvements: [],
        wholes: [],
      }),
    ).toMatchObject({ valid: true });
  });

  it("asks for a name and a kind", async () => {
    expect(await errorsOf({ name: " ", kinds: [null] })).toEqual([
      "Give the object a name.",
      "Pick what kind of physical object it is.",
    ]);
  });

  it.each([
    [
      MARCS_PHONE,
      "Marc's phone is an individual, not a kind; pick what kind of thing it is.",
    ],
    [BLUE, "blue is a value, not a kind of physical object."],
    [COLOUR, "colour is a kind of aspect, not a kind of physical object."],
    ["4729", "relator is a role, not a kind of physical object."],
    [
      MEETING,
      "meeting is a kind of occurrence, not a kind of physical object.",
    ],
  ])("refuses %s as a kind", async (kind, error) => {
    expect(await errorsOf({ kinds: [kind] })).toEqual([error]);
  });

  it("takes several kinds, but each once", async () => {
    expect(await errorsOf({ kinds: [MOBILE_PHONE, "670024"] })).toEqual([]);
    expect(await errorsOf({ kinds: [MOBILE_PHONE, MOBILE_PHONE] })).toEqual([
      "mobile phone is picked twice as a kind.",
    ]);
  });

  it("checks each aspect row as Individual Aspect does, by row", async () => {
    expect(
      await errorsOf({
        aspects: [
          { name: "", kind: null, value: { mode: "none" } },
          {
            name: "Zephyr's phone-colour",
            kind: MASS,
            value: { mode: "quality", quality: BLUE, newQuality: null },
          },
          {
            name: "Zephyr's phone-info",
            kind: "970035",
            value: { mode: "number", number: "0,19", unit: COLOUR },
          },
          {
            name: "Zephyr's phone-tint",
            kind: COLOUR,
            value: {
              mode: "quality",
              quality: null,
              newQuality: { name: "Blue", definition: "" },
            },
          },
        ],
      }),
    ).toEqual([
      "Aspect 1: give it a name.",
      "Aspect 1: Pick the kind of aspect.",
      "Aspect 2: blue is not a value of mass.",
      "Aspect 3: API standard is a kind of information, not of aspect.",
      `Aspect 3: "0,19" isn't written as a number: ${howToWriteNumber("0,19")}.`,
      "Aspect 3: colour is not a unit of measure.",
      expect.stringMatching(/^Aspect 4: .*Blue/),
    ]);
  });

  it("refuses two aspects with the same name", async () => {
    expect(
      await errorsOf({
        aspects: [
          payload.aspects[0],
          { ...payload.aspects[1], name: "Zephyr's phone-colour" },
        ],
      }),
    ).toEqual(['Two aspects are called "Zephyr\'s phone-colour".']);
  });

  it("takes any way of taking part under 4767", async () => {
    expect(
      await errorsOf({
        involvements: [{ occurrence: CHAT, relation: "4761" }],
      }),
    ).toEqual([]);
  });

  it.each([
    [
      { occurrence: null, relation: PARTICIPANT },
      "Involvement 1: pick the occurrence it takes part in.",
    ],
    [
      { occurrence: CHAT, relation: null },
      "Involvement 1: pick how it takes part (e.g. participant).",
    ],
    [
      { occurrence: MEETING, relation: PARTICIPANT },
      "Involvement 1: meeting is a kind, not an individual; pick an occurrence itself.",
    ],
    [
      { occurrence: DESK_SET, relation: PARTICIPANT },
      "Involvement 1: Zephyr's desk set is not an occurrence.",
    ],
    [
      { occurrence: CHAT, relation: INVOLVEMENT },
      "Involvement 1: pick a particular way of taking part (participant, performer…), not involvement in an occurrence itself.",
    ],
    [
      { occurrence: CHAT, relation: PLACE },
      "Involvement 1: a place of occurrence is given on the occurrence (Individual Occurrence), not here.",
    ],
    [
      { occurrence: CHAT, relation: "1190" },
      "Involvement 1: assembly relation of a part in a whole individual physical object is not a way of taking part in an occurrence.",
    ],
  ])("refuses the involvement %j", async (involvement, error) => {
    expect(await errorsOf({ involvements: [involvement] })).toEqual([error]);
  });

  it("refuses the same involvement twice", async () => {
    expect(
      await errorsOf({
        involvements: [
          { occurrence: CHAT, relation: PARTICIPANT },
          { occurrence: CHAT, relation: PARTICIPANT },
        ],
      }),
    ).toEqual([
      "Phone chat, catchup is listed twice with involvement as participant.",
    ]);
  });

  it.each([
    [null, "Whole 1: pick the object it is a part of."],
    [
      "670024",
      "Whole 1: car is a kind, not an individual; pick a physical object itself.",
    ],
    [CHAT, "Whole 1: Phone chat, catchup is not a physical object."],
  ])("refuses %s as a whole", async (whole, error) => {
    expect(await errorsOf({ wholes: [whole] })).toEqual([error]);
  });

  it("refuses the same whole twice", async () => {
    expect(await errorsOf({ wholes: [DESK_SET, DESK_SET] })).toEqual([
      "Zephyr's desk set is picked twice as a whole.",
    ]);
  });

  it("looks the picks up in one metadata call, and each relation's ancestors", async () => {
    calls.length = 0;
    await check({ aspects: [] });
    expect(calls).toEqual([
      `metadata ${[MOBILE_PHONE, CHAT, PARTICIPANT, DESK_SET]}`,
      `ancestors ${PARTICIPANT}`,
    ]);
  });
});
