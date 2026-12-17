import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { QualifyInformationWriter } from "../definition/qualify-information.writer";
import { InformationValidator } from "../shared/information.validator";
import type { QualifiedKind } from "../../qualification";
import { Uid } from "@relica/types";

// #1123: Clarity2 checks that Qualify Information adds named, new values to
// information or a kind under it, whatever category that kind reports: a
// copy of a drawing is also a physical object, a vendor document also a
// role, and the library gives "character set" values. Aspects have Qualify
// Aspect, and a value is not a kind. The verdict travels with the preview,
// and the form keeps Submit shut on it.

type Payload = PayloadOf<"qualify-information">;

const INFORMATION = "970002";
const ASPECT = "790229";
const API_STANDARD = "970035";
const payload: Payload = {
  modelType: "qualify-information",
  uid: "1",
  information: API_STANDARD,
  values: [{ name: "API 9999", definition: "for the testing of widget pumps" }],
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

const KIND = "kind";
// name, nature, category, ancestors
const ENTITIES: Record<Uid, [string, string, string, Uid[]]> = {
  [API_STANDARD]: ["API standard", KIND, "information", [INFORMATION, ASPECT]],
  [INFORMATION]: ["information", KIND, "information", [ASPECT]],
  // Under information, but reported as a physical object and a role.
  "493420": [
    "supplier's copy of a final drawing",
    KIND,
    "physical-object",
    [INFORMATION, "730044"],
  ],
  493478: ["vendor drawing", KIND, "role", [INFORMATION, "160170", ASPECT]],
  "550003": ["colour", KIND, "aspect", [ASPECT]],
  "4729": ["relator", KIND, "role", ["160170", ASPECT]],
  "670024": ["car", KIND, "physical-object", ["730044"]],
  "970014": ["confidential information", "qualification", "information", []],
  1000000085: ["Bedtime!", "individual", "occurrence", []],
};

/** What the lookup answers for one pick. */
const picked = (
  uid: Uid,
  existing: string[] = ["API 5CT", "API 610"],
): QualifiedKind => ({
  names: new Map([[uid, ENTITIES[uid][0]]]),
  metadata: new Map([
    [uid, { nature: ENTITIES[uid][1], category: ENTITIES[uid][2] }],
  ]),
  ancestors: ENTITIES[uid][3],
  existing,
});

const check = (p: Payload, existing?: string[]) =>
  new InformationValidator().checkQualifyInformation(
    p,
    p.information
      ? picked(p.information, existing)
      : { names: new Map(), metadata: new Map(), ancestors: [], existing: [] },
  );

describe("information validator: Qualify Information checks", () => {
  it("passes a new, named value of a kind of information", () => {
    expect(check(payload)).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it.each([
    [INFORMATION, "information itself"],
    ["493420", "a copy of a drawing (also a physical object)"],
    ["493478", "a vendor document (also a role)"],
  ])("passes %p, %s", (information) => {
    expect(check({ ...payload, information }, []).valid).toBe(true);
  });

  it("needs a kind and a value", () => {
    expect(check({ ...payload, information: null, values: [] }).errors).toEqual(
      [
        "Pick the kind of information whose values you're adding.",
        "Add a value.",
      ],
    );
  });

  it.each([
    [
      "550003",
      "colour is a kind of aspect; its values are added with Qualify Aspect.",
    ],
    ["4729", "relator is a kind of role, not of information."],
    ["670024", "car is a kind of physical object, not of information."],
    [
      "970014",
      "confidential information is a value, not a kind of information; pick the kind it is a value of.",
    ],
    ["1000000085", "Bedtime! is not a kind of information."],
  ])("says why %p can't be given values", (information, message) => {
    expect(check({ ...payload, information }).errors).toEqual([message]);
  });

  it("checks each value's name: empty, repeated, the kind's own, or one it has", () => {
    const { errors } = check({
      ...payload,
      values: [
        { name: "", definition: "x" },
        { name: "API 9999", definition: "" },
        { name: "api 9999", definition: "" },
        { name: "API Standard", definition: "" },
        { name: "API 610", definition: "" },
      ],
    });
    expect(errors).toEqual([
      "Value 1: give it a name, or remove the row.",
      'Value 3: "api 9999" is already in the list.',
      "Value 4: a value can't have the kind's own name.",
      'Value 5: API standard already has a value called "API 610".',
    ]);
  });
});

describe("qualify-information writer: checkModel", () => {
  const archivist = (uid: Uid, values: string[] = []) => ({
    getEntitiesMetadata: jest.fn(async () => picked(uid).metadata),
    getAncestors: jest.fn(async () => ENTITIES[uid][3]),
    getQualificationNames: jest.fn(async () => values),
  });
  const writerWith = (archivistService: any) =>
    new QualifyInformationWriter(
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

  it("reads the kind's metadata, ancestors and values from the caller's collections", async () => {
    const a = archivist(API_STANDARD, ["API 9999"]);

    const result = await writerWith(a).checkModel(payload, scope);

    expect(a.getEntitiesMetadata).toHaveBeenCalledWith(
      [API_STANDARD],
      ["1000000000"],
    );
    expect(a.getAncestors).toHaveBeenCalledWith(API_STANDARD, ["1000000000"]);
    expect(a.getQualificationNames).toHaveBeenCalledWith(API_STANDARD, [
      "1000000000",
    ]);
    expect(result.errors).toEqual([
      'Value 1: API standard already has a value called "API 9999".',
    ]);
  });

  it("takes a kind under information that reports another category", async () => {
    const a = archivist("493420");

    const result = await writerWith(a).checkModel(
      { ...payload, information: "493420" },
      scope,
    );

    expect(a.getQualificationNames).toHaveBeenCalledWith("493420", [
      "1000000000",
    ]);
    expect(result.valid).toBe(true);
  });

  it("needs no ancestors for information itself", async () => {
    const a = archivist(INFORMATION);

    const result = await writerWith(a).checkModel(
      { ...payload, information: INFORMATION },
      scope,
    );

    expect(a.getAncestors).not.toHaveBeenCalled();
    expect(result.valid).toBe(true);
  });

  it("doesn't look for values of something that isn't under information", async () => {
    const a = archivist("550003");

    const result = await writerWith(a).checkModel(
      { ...payload, information: "550003" },
      scope,
    );

    expect(a.getQualificationNames).not.toHaveBeenCalled();
    expect(result.valid).toBe(false);
  });

  it("refuses a model without the payload tag", async () => {
    const result = await writerWith({}).checkModel(
      { information: API_STANDARD, values: [] },
      { visibleCollections: [] },
    );

    expect(result).toEqual({
      valid: false,
      errors: [
        "New values of a kind of information are written from the Qualify Information form's payload (modelType qualify-information)",
      ],
      warnings: [],
    });
  });
});
