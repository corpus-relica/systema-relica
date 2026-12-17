import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { QualifyAspectWriter } from "../definition/qualify-aspect.writer";
import { AspectValidator } from "../shared/aspect.validator";
import type { QualifiedKind } from "../../qualification";
import { Uid } from "@relica/types";

// #1122: Clarity2 checks that Qualify Aspect adds named, new values to a
// kind of aspect. Information kinds and roles have their own forms, and a
// value is not a kind. The verdict travels with the preview, and the form
// keeps Submit shut on it.

type Payload = PayloadOf<"qualify-aspect">;

const COLOUR = "550003";
const payload: Payload = {
  modelType: "qualify-aspect",
  uid: "1",
  aspect: COLOUR,
  values: [{ name: "teal", definition: "between green and blue" }],
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  [COLOUR]: ["colour", KIND, "aspect"],
  "970035": ["API standard", KIND, "information"],
  "4729": ["relator", KIND, "role"],
  "551599": ["blue", "qualification", "aspect"],
  "670024": ["car", KIND, "physical-object"],
};

const picked = (existing: string[] = ["blue", "red"]): QualifiedKind => ({
  names: new Map(Object.entries(ENTITIES).map(([uid, [name]]) => [uid, name])),
  metadata: new Map(
    Object.entries(ENTITIES).map(([uid, [, nature, category]]) => [
      uid,
      { nature, category },
    ]),
  ),
  ancestors: [],
  existing,
});

const check = (p: Payload, existing?: string[]) =>
  new AspectValidator().checkQualifyAspect(p, picked(existing));

describe("aspect validator: Qualify Aspect checks", () => {
  it("passes a new, named value of a kind of aspect", () => {
    expect(check(payload)).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("needs an aspect and a value", () => {
    expect(check({ ...payload, aspect: null, values: [] }).errors).toEqual([
      "Pick the aspect whose values you're adding.",
      "Add a value.",
    ]);
  });

  it.each([
    [
      "970035",
      "API standard is a kind of information; its values are added with Qualify Information.",
    ],
    ["4729", "relator is a role, and a role has no values."],
    [
      "551599",
      "blue is a value, not a kind of aspect; pick the aspect it is a value of.",
    ],
    ["670024", "car is not a kind of aspect."],
  ])("says why %p can't be given values", (aspect, message) => {
    expect(check({ ...payload, aspect }).errors).toEqual([message]);
  });

  it("checks each value's name: empty, repeated, the aspect's own, or one it has", () => {
    const { errors } = check({
      ...payload,
      values: [
        { name: "", definition: "x" },
        { name: "teal", definition: "" },
        { name: "Teal", definition: "" },
        { name: "Colour", definition: "" },
        { name: "Blue", definition: "" },
      ],
    });
    expect(errors).toEqual([
      "Value 1: give it a name, or remove the row.",
      'Value 3: "Teal" is already in the list.',
      "Value 4: a value can't have the aspect's own name.",
      'Value 5: colour already has a value called "Blue".',
    ]);
  });
});

describe("qualify-aspect writer: checkModel", () => {
  const writerWith = (archivist: any) =>
    new QualifyAspectWriter(
      new AspectValidator(),
      new NameReader({
        getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
          uids.map((uid) => ({
            uid,
            facts: [{ lh_object_name: ENTITIES[uid]?.[0] ?? `name of ${uid}` }],
          })),
        ),
      } as any),
      archivist,
    );

  it("reads the aspect's metadata and values from the caller's collections", async () => {
    const getEntitiesMetadata = jest.fn(async () => picked().metadata);
    const getQualificationNames = jest.fn(async () => ["teal"]);
    const writer = writerWith({ getEntitiesMetadata, getQualificationNames });

    const result = await writer.checkModel(payload, {
      visibleCollections: ["1000000000"],
    });

    expect(getEntitiesMetadata).toHaveBeenCalledWith([COLOUR], ["1000000000"]);
    expect(getQualificationNames).toHaveBeenCalledWith(COLOUR, ["1000000000"]);
    expect(result.errors).toEqual([
      'Value 1: colour already has a value called "teal".',
    ]);
  });

  it("doesn't look for values of something that isn't a kind of aspect", async () => {
    const getEntitiesMetadata = jest.fn(async () => picked().metadata);
    const getQualificationNames = jest.fn(async () => []);
    const writer = writerWith({ getEntitiesMetadata, getQualificationNames });

    const result = await writer.checkModel(
      { ...payload, aspect: "4729" },
      { visibleCollections: ["1000000000"] },
    );

    expect(getQualificationNames).not.toHaveBeenCalled();
    expect(result.valid).toBe(false);
  });

  it("refuses a model without the payload tag", async () => {
    const writer = writerWith({});

    const result = await writer.checkModel(
      { aspect: COLOUR, values: [] },
      { visibleCollections: [] },
    );

    expect(result).toEqual({
      valid: false,
      errors: [
        "New values of an aspect are written from the Qualify Aspect form's payload (modelType qualify-aspect)",
      ],
      warnings: [],
    });
  });
});
