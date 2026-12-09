import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { PieceOfInformationWriter } from "../definition/piece-of-information.writer";
import {
  InformationValidator,
  PickedForInformation,
} from "../shared/information.validator";
import { Uid } from "@relica/types";

// #1121: the Information form's content checks. The kinds are information
// or kinds under it (by ancestors, as Qualify Information takes them), the
// name is not already a value of a picked kind, what it is about is an
// individual with a relation under 1273 ("is depicted in" waits for file
// management), and each carrier is an individual physical object.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const INFORMATION = "970002";
const NOTE = "490217";
const STATEMENT = "491285";
const CHARACTER_SET = "493420";
const COLOUR = "550003";
const CONFIDENTIAL = "1500001";
const ROOF = "1000006815";
const MIKE = "1000000087";
const PRINTOUT = "1000006748";
const DEMO = "1000006976";
const CAR = "40001";
const ABOUT = "1273";
const DESCRIBED_IN = "5046";
const SPECIFICATION = "5870";
const DEPICTED_IN = "1000004332";
const PARTICIPANT = "5644";

// uid: [name, nature, category, ancestors]
const ENTITIES: Record<Uid, [string, string, string, Uid[]]> = {
  [INFORMATION]: ["information", "kind", "information", ["790229", "730000"]],
  [NOTE]: ["note", "kind", "information", [INFORMATION, "790229", "730000"]],
  [STATEMENT]: ["statement", "kind", "information", [INFORMATION, "730000"]],
  [CHARACTER_SET]: [
    "character set",
    "kind",
    "physical-object",
    [INFORMATION, "730044", "730000"],
  ],
  [COLOUR]: ["colour", "kind", "aspect", ["790229", "730000"]],
  [CONFIDENTIAL]: ["confidential", "qualification", "information", []],
  [ROOF]: ["the roof", "individual", "physical-object", []],
  [MIKE]: ["Theo Hale", "individual", "physical-object", []],
  [PRINTOUT]: ["printout", "individual", "physical-object", []],
  [DEMO]: ["Prep the demo", "individual", "occurrence", []],
  [CAR]: ["car", "kind", "physical-object", ["730044", "730000"]],
  [ABOUT]: [
    "information about an individual thing",
    "kind",
    "relation",
    ["5586", "4719", "2850", "730000"],
  ],
  [DESCRIBED_IN]: [
    "inclusion of information about an individual thing",
    "kind",
    "relation",
    [ABOUT, "5586", "4719", "2850", "730000"],
  ],
  [SPECIFICATION]: [
    "specification of an individual thing",
    "kind",
    "relation",
    [ABOUT, "5586", "4719", "2850", "730000"],
  ],
  [DEPICTED_IN]: [
    "is depicted in",
    "kind",
    "relation",
    [DESCRIBED_IN, ABOUT, "5586", "4719", "2850", "730000"],
  ],
  [PARTICIPANT]: [
    "involvement as participant",
    "kind",
    "relation",
    ["4767", "2850", "730000"],
  ],
};

const picked = (
  uids: Uid[],
  valuesOf: Record<Uid, string[]> = {},
): PickedForInformation => ({
  metadata: new Map(
    uids.map((uid) => [
      uid,
      { nature: ENTITIES[uid][1], category: ENTITIES[uid][2] },
    ]),
  ),
  names: new Map(uids.map((uid) => [uid, ENTITIES[uid][0]])),
  ancestors: new Map(uids.map((uid) => [uid, ENTITIES[uid][3]])),
  valuesOf: new Map(
    uids.map((uid) => [uid, valuesOf[uid] ?? []] as [Uid, string[]]),
  ),
  depiction: DEPICTED_IN,
});

const payload: PayloadOf<"piece-of-information"> = {
  modelType: "piece-of-information",
  uid: "1",
  name: "Kitchen leak note",
  kinds: [NOTE],
  text: "Water comes through over the kitchen when it rains.",
  about: [
    { subject: ROOF, relation: DESCRIBED_IN },
    { subject: MIKE, relation: DESCRIBED_IN },
  ],
  carriers: [PRINTOUT],
  meta: { collection: COLLECTION },
};

const ALL: Uid[] = Object.keys(ENTITIES);
const check = (
  p: PayloadOf<"piece-of-information">,
  valuesOf: Record<Uid, string[]> = {},
) =>
  new InformationValidator().checkPieceOfInformation(p, picked(ALL, valuesOf));

describe("piece-of-information checks (#1121)", () => {
  it("accepts the sample", () => {
    expect(check(payload)).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("accepts several kinds, information itself, and a kind under information that reports another category", () => {
    expect(
      check({
        ...payload,
        kinds: [NOTE, STATEMENT, INFORMATION, CHARACTER_SET],
      }).errors,
    ).toEqual([]);
  });

  it("needs a name and a kind", () => {
    expect(check({ ...payload, name: "  ", kinds: [] }).errors).toEqual([
      "Give the information a name.",
      "Pick what kind of information it is.",
    ]);
  });

  it.each([
    [COLOUR, "colour is a kind of aspect, not of information."],
    [
      CONFIDENTIAL,
      "confidential is a value, not a kind of information; pick the kind it is a value of.",
    ],
    [ROOF, "the roof is not a kind of information."],
    [CAR, "car is a kind of physical object, not of information."],
  ])("says why %p can't be its kind", (kind, message) => {
    expect(check({ ...payload, kinds: [kind] }).errors).toEqual([message]);
  });

  it("reports an empty kind row and a kind picked twice", () => {
    expect(check({ ...payload, kinds: [NOTE, null, NOTE] }).errors).toEqual([
      "Kind 2: pick a kind of information, or remove the row.",
      "note is picked twice as a kind.",
    ]);
  });

  it("refuses a name a picked kind already has as a value, or the kind's own name", () => {
    expect(
      check(
        { ...payload, kinds: [NOTE, STATEMENT] },
        { [STATEMENT]: ["kitchen leak note"] },
      ).errors,
    ).toEqual([
      'Name: statement already has a value called "Kitchen leak note".',
    ]);
    expect(check({ ...payload, name: "Note" }).errors).toEqual([
      "Name: a value can't have the kind's own name.",
    ]);
  });

  it("only warns when there is no text", () => {
    expect(check({ ...payload, text: " " })).toEqual({
      valid: true,
      errors: [],
      warnings: ["There's no text: the information will have only its name."],
    });
  });

  it("takes any individual as what it is about, with 1273 or a relation under it", () => {
    expect(
      check({
        ...payload,
        about: [
          { subject: DEMO, relation: ABOUT },
          { subject: ROOF, relation: SPECIFICATION },
        ],
      }).errors,
    ).toEqual([]);
  });

  it("checks each about row", () => {
    expect(
      check({
        ...payload,
        about: [
          { subject: null, relation: null },
          { subject: NOTE, relation: DESCRIBED_IN },
          { subject: CONFIDENTIAL, relation: DESCRIBED_IN },
          { subject: ROOF, relation: PARTICIPANT },
          { subject: MIKE, relation: DEPICTED_IN },
          { subject: ROOF, relation: CAR },
        ],
      }).errors,
    ).toEqual([
      "About 1: pick what it is about.",
      "About 1: pick how it is about it (e.g. is described in).",
      "About 2: note is a kind, not an individual; pick an individual itself.",
      "About 3: confidential is a value, not an individual.",
      "About 4: involvement as participant is not a way for information to be about something.",
      'About 5: "is depicted in" waits for file management; pick another relation for now.',
      "About 6: car is not a way for information to be about something.",
    ]);
  });

  it("reports a subject listed twice with the same relation, but not with two", () => {
    expect(
      check({
        ...payload,
        about: [
          { subject: ROOF, relation: DESCRIBED_IN },
          { subject: ROOF, relation: DESCRIBED_IN },
          { subject: ROOF, relation: SPECIFICATION },
        ],
      }).errors,
    ).toEqual([
      "the roof is listed twice with inclusion of information about an individual thing.",
    ]);
  });

  it("checks each carrier", () => {
    expect(
      check({
        ...payload,
        carriers: [null, DEMO, CAR, PRINTOUT, PRINTOUT],
      }).errors,
    ).toEqual([
      "Carrier 1: pick what it is presented on, or remove the row.",
      "Carrier 2: Prep the demo is not a physical object.",
      "Carrier 3: car is a kind, not an individual; pick a physical object itself.",
      "printout is picked twice as a carrier.",
    ]);
  });
});

describe("piece-of-information writer: checkModel", () => {
  const archivist = (valuesOf: Record<Uid, string[]> = {}) => ({
    getEntitiesMetadata: jest.fn(async (uids: Uid[]) => picked(uids).metadata),
    getAncestors: jest.fn(async (uid: Uid) => ENTITIES[uid][3]),
    getQualificationNames: jest.fn(async (uid: Uid) => valuesOf[uid] ?? []),
    findSubtypeByName: jest.fn(async () => DEPICTED_IN),
  });
  const writerWith = (archivistService: any) =>
    new PieceOfInformationWriter(
      new InformationValidator(),
      new NameReader({
        getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
          uids.map((uid) => ({
            uid,
            facts: [{ lh_object_name: ENTITIES[uid]?.[0] ?? `name of ${uid}` }],
          })),
        ),
      } as any),
      archivistService,
    );
  const scope = { visibleCollections: ["1000000000"] };

  it("reads the picks, the kinds' and relations' ancestors, the kinds' values and the depiction relation from the caller's collections", async () => {
    const a = archivist({ [NOTE]: ["Kitchen leak note"] });

    const result = await writerWith(a).checkModel(payload, scope);

    expect(a.getEntitiesMetadata).toHaveBeenCalledWith(
      [NOTE, ROOF, DESCRIBED_IN, MIKE, PRINTOUT],
      ["1000000000"],
    );
    expect(a.getAncestors.mock.calls).toEqual([
      [NOTE, ["1000000000"]],
      [DESCRIBED_IN, ["1000000000"]],
    ]);
    expect(a.getQualificationNames).toHaveBeenCalledWith(NOTE, ["1000000000"]);
    expect(a.findSubtypeByName).toHaveBeenCalledWith(
      DESCRIBED_IN,
      "is depicted in",
      ["1000000000"],
    );
    expect(result.errors).toEqual([
      'Name: note already has a value called "Kitchen leak note".',
    ]);
  });

  it("refuses the depiction relation it found by name", async () => {
    const result = await writerWith(archivist()).checkModel(
      { ...payload, about: [{ subject: ROOF, relation: DEPICTED_IN }] },
      scope,
    );

    expect(result.errors).toEqual([
      'About 1: "is depicted in" waits for file management; pick another relation for now.',
    ]);
  });

  it("doesn't look for the depiction relation when nothing is about anything", async () => {
    const a = archivist();

    await writerWith(a).checkModel({ ...payload, about: [] }, scope);

    expect(a.findSubtypeByName).not.toHaveBeenCalled();
  });

  it("doesn't look up ancestors or values of something that isn't a kind", async () => {
    const a = archivist();

    await writerWith(a).checkModel(
      { ...payload, kinds: [ROOF], about: [], carriers: [] },
      scope,
    );

    expect(a.getAncestors).not.toHaveBeenCalled();
    expect(a.getQualificationNames).not.toHaveBeenCalled();
  });

  it("refuses a model without the payload tag", async () => {
    const result = await writerWith({}).checkModel(
      { name: "field notes", supertypes: ["970002"] },
      { visibleCollections: [] },
    );

    expect(result).toEqual({
      valid: false,
      errors: [
        "A piece of information is written from the Information form's payload (modelType piece-of-information)",
      ],
      warnings: [],
    });
  });
});
