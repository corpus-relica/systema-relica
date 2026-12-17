import { howToWriteNumber } from "@relica/types";
import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { AspectWriter } from "../definition/aspect.writer";
import { AspectValidator } from "../shared/aspect.validator";
import { Uid } from "@relica/types";

// #1118: Clarity2 checks that Individual Aspect gives the aspect a name, one
// owner that is an individual (of any category: weather states own most
// aspects on dev), a kind of aspect (not a role, information or a value),
// and a value that fits its mode: a quality of the kind or of one of its
// supertypes, a new quality the kind doesn't have yet, or a number with a
// unit of measure (anything on a scale). The verdict travels with the
// preview, and the form keeps Submit shut on it.

type Payload = PayloadOf<"individual-aspect">;

const ASPECT = "790229";
const SCALE = "1733";
const PHONE = "1000000099";
const WEATHER = "1000006623";
const MASS = "550020";
const COLOUR = "550003";
const PHONE_COLOUR = "1900000001";
const BLUE = "550004";
const HOW = howToWriteNumber("a lot");
const KG = "570039";

const KIND = "kind";
const INDIVIDUAL = "individual";
const VALUE = "qualification";
// name, nature, category, ancestors, kinds it is a value of, its values
const ENTITIES: Record<
  number,
  [string, string, string, Uid[], Uid[], string[]]
> = {
  [PHONE]: ["Marc's phone", INDIVIDUAL, "physical-object", [], [], []],
  [WEATHER]: ["Oakland - weather state", INDIVIDUAL, "state", [], [], []],
  [MASS]: ["mass", KIND, "aspect", [ASPECT], [], []],
  [COLOUR]: ["colour", KIND, "aspect", [ASPECT], [], ["blue", "red"]],
  // A subtype of colour: colour's values fit it.
  [PHONE_COLOUR]: ["phone colour", KIND, "aspect", [COLOUR, ASPECT], [], []],
  [BLUE]: ["blue", VALUE, "aspect", [], [COLOUR], []],
  [KG]: ["kg", VALUE, "aspect", ["570651", SCALE], ["570651"], []],
  "4729": ["relator", KIND, "role", ["160170", ASPECT], [], []],
  "970035": ["API standard", KIND, "information", ["970002", ASPECT], [], []],
  "670024": ["car", KIND, "physical-object", ["730044"], [], []],
};

const payload: Payload = {
  modelType: "individual-aspect",
  uid: "1",
  name: "Marc's phone-mass",
  nature: "individual",
  category: "aspect",
  kind: MASS,
  possessor: PHONE,
  value: { mode: "number", number: "0.21", unit: KG },
  meta: { collection: { uid: "1000006985", name: "benson's Facts" } },
};

const calls: string[] = [];
const writer = () =>
  new AspectWriter(
    new AspectValidator(),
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
      getValueKinds: jest.fn(async (uid: Uid) => {
        calls.push(`value kinds ${uid}`);
        return ENTITIES[uid][4];
      }),
      getQualificationNames: jest.fn(async (uid: Uid) => {
        calls.push(`values ${uid}`);
        return ENTITIES[uid][5];
      }),
    } as any,
  );

const check = (p: Payload) =>
  writer().checkModel(p, { visibleCollections: ["1000006985"] });

const colourOf = (value: Payload["value"], kind = COLOUR): Payload => ({
  ...payload,
  name: "Marc's phone-colour",
  kind,
  value,
});

describe("aspect validator: Individual Aspect checks", () => {
  it("passes the number sample", async () => {
    expect(await check(payload)).toEqual({
      valid: true,
      errors: [],
      warnings: [],
    });
  });

  it.each([
    ["no value", { mode: "none" }],
    ["a number with no unit", { mode: "number", number: "0", unit: null }],
    ["a negative decimal", { mode: "number", number: "-122.2712", unit: null }],
    [
      "a number with trailing zeros",
      { mode: "number", number: "3.40", unit: KG },
    ],
  ])("passes %s", async (_, value) => {
    expect((await check({ ...payload, value: value as any })).valid).toBe(true);
  });

  it("takes an owner of any category, e.g. a weather state", async () => {
    expect((await check({ ...payload, possessor: WEATHER })).valid).toBe(true);
  });

  it("takes a quality of the kind, or of one of its supertypes", async () => {
    const existing = {
      mode: "quality",
      quality: BLUE,
      newQuality: null,
    } as const;
    expect((await check(colourOf(existing))).valid).toBe(true);
    expect((await check(colourOf(existing, PHONE_COLOUR))).valid).toBe(true);
  });

  it("takes a new quality the kind doesn't have yet", async () => {
    const teal = {
      mode: "quality",
      quality: null,
      newQuality: { name: "teal", definition: "between green and blue" },
    } as const;
    expect((await check(colourOf(teal))).valid).toBe(true);
  });

  it("needs a name, an owner, a kind and, in quality mode, a quality", async () => {
    const result = await check({
      ...payload,
      name: " ",
      possessor: null,
      kind: null,
      value: { mode: "quality", quality: null, newQuality: null },
    });
    expect(result.errors).toEqual([
      "Give the aspect a name.",
      "Pick the owner: the individual that has this aspect.",
      "Pick the kind of aspect.",
      "Pick the quality, or type a new one.",
    ]);
  });

  it.each([
    [
      MASS,
      "mass is a kind, not an individual; pick the individual that has the aspect.",
    ],
    [BLUE, "blue is a value, not an individual."],
  ])("refuses owner %p", async (possessor, error) => {
    expect((await check({ ...payload, possessor })).errors).toEqual([error]);
  });

  it.each([
    [
      BLUE,
      "blue is a value, not a kind of aspect; pick the aspect it is a value of.",
    ],
    ["4729", "relator is a role, not a kind of aspect."],
    ["970035", "API standard is a kind of information, not of aspect."],
    ["670024", "car is not a kind of aspect."],
    [PHONE, "Marc's phone is not a kind of aspect."],
  ])("refuses kind %p", async (kind, error) => {
    expect((await check({ ...payload, kind })).errors).toEqual([error]);
  });

  it("refuses a quality that isn't a value of the kind", async () => {
    const result = await check({
      ...payload,
      value: { mode: "quality", quality: BLUE, newQuality: null },
    });
    expect(result.errors).toEqual(["blue is not a value of mass."]);
  });

  it.each([
    [" ", "Give the new quality a name."],
    ["Blue", 'The new quality: colour already has a value called "Blue".'],
    ["colour", "The new quality: a value can't have the aspect's own name."],
  ])("refuses new quality %p", async (name, error) => {
    const result = await check(
      colourOf({
        mode: "quality",
        quality: null,
        newQuality: { name, definition: "" },
      }),
    );
    expect(result.errors).toEqual([error]);
  });

  it.each([
    ["", "Give the number."],
    // MDR-003 (#31): the text is the number, so it is written plainly and
    // never tidied; the message says how
    ["0,21", `"0,21" isn't written as a number: ${HOW}.`],
    ["a lot", `"a lot" isn't written as a number: ${HOW}.`],
    ["1e3", `"1e3" isn't written as a number: ${HOW}.`],
    [" 3.4", `" 3.4" isn't written as a number: ${HOW}.`],
    [".5", `".5" isn't written as a number: ${howToWriteNumber(".5")}.`],
  ])("refuses number %p", async (number, error) => {
    const result = await check({
      ...payload,
      value: { mode: "number", number, unit: KG },
    });
    expect(result.errors).toEqual([error]);
  });

  it("refuses a unit that isn't on a scale", async () => {
    const result = await check({
      ...payload,
      value: { mode: "number", number: "1", unit: COLOUR },
    });
    expect(result.errors).toEqual(["colour is not a unit of measure."]);
  });

  it("looks up only what the checks need", async () => {
    calls.length = 0;
    await check(payload);
    expect(calls).toEqual([
      `metadata ${MASS},${PHONE},${KG}`,
      `ancestors ${KG}`,
    ]);

    calls.length = 0;
    await check(colourOf({ mode: "quality", quality: BLUE, newQuality: null }));
    expect(calls).toEqual([
      `metadata ${COLOUR},${PHONE},${BLUE}`,
      `ancestors ${COLOUR}`,
      `value kinds ${BLUE}`,
    ]);

    calls.length = 0;
    await check(
      colourOf({
        mode: "quality",
        quality: null,
        newQuality: { name: "teal", definition: "" },
      }),
    );
    expect(calls).toEqual([`metadata ${COLOUR},${PHONE}`, `values ${COLOUR}`]);
  });
});
