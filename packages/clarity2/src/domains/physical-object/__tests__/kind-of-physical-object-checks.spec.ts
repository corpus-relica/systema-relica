import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { PhysicalObjectWriter } from "../definition/physical-object.writer";
import {
  PhysicalObjectValidator,
  PickedEntities,
} from "../shared/physical-object.validator";
import { Uid } from "@relica/types";

// #1110: Clarity2 checks that a Kind of Physical Object is a complete
// definition and that each pick is the kind of thing its field means. The
// verdict travels with the preview, and the form keeps Submit shut on it.

type Payload = PayloadOf<"kind-of-physical-object">;

const payload: Payload = {
  modelType: "kind-of-physical-object",
  uid: "1",
  name: "red car",
  nature: "kind",
  category: "physical-object",
  definitions: ["of which its colour is red"],
  supertypes: ["670024"],
  defining_aspects: [
    {
      name: "colour of a red car",
      aspect: "550003",
      value: "551759",
      newValue: null,
    },
  ],
  defining_components: [
    { part: "1000006814", perWhole: { min: 1, max: 1 }, perPart: null },
  ],
  intended_functions: ["193426"],
  defining_roles: ["160170"],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  "670024": ["car", KIND, "physical-object"],
  "550003": ["colour", KIND, "aspect"],
  "551759": ["red", "qualification", "aspect"],
  "1000006814": ["Roof", KIND, "physical-object"],
  "193426": ["transport", KIND, "occurrence"],
  "160170": ["role", KIND, "role"],
  "730063": ["artefact", KIND, "physical-object"],
  "900001": ["my car", "individual", "physical-object"],
  "900002": ["low", KIND, "aspect"],
};

const picked: PickedEntities = {
  names: new Map(Object.entries(ENTITIES).map(([uid, [name]]) => [uid, name])),
  metadata: new Map(
    Object.entries(ENTITIES).map(([uid, [, nature, category]]) => [
      uid,
      { nature, category },
    ]),
  ),
};

const check = (changes: Partial<Payload>) =>
  new PhysicalObjectValidator().checkKindOfPhysicalObject(
    { ...payload, ...changes },
    picked,
  );

describe("Kind of Physical Object checks", () => {
  it("passes a complete definition", () => {
    expect(check({})).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("wants a name, a supertype and a definition", () => {
    expect(check({ name: " " }).errors).toEqual(["The kind needs a name."]);
    expect(check({ supertypes: [null] }).errors).toEqual(["Pick a supertype."]);
    expect(check({ definitions: [""] }).errors).toEqual([
      "Give the definition: what makes it a car?",
    ]);
  });

  it("wants each supertype and part to be a kind of physical object", () => {
    expect(check({ supertypes: ["550003"] }).errors).toEqual([
      "colour is not a kind of physical object, so it can't be the supertype.",
    ]);
    expect(
      check({
        defining_components: [
          { part: "900001", perWhole: null, perPart: null },
        ],
      }).errors,
    ).toEqual(["Defining part 1: my car is not a kind of physical object."]);
  });

  it("wants an aspect kind, a value that qualifies an aspect, and a name", () => {
    expect(
      check({
        defining_aspects: [
          { name: "", aspect: "670024", value: "900002", newValue: null },
        ],
      }).errors,
    ).toEqual([
      "Defining aspect 1: car is not a kind of aspect.",
      "Defining aspect 1: low is not a value (a qualification of an aspect).",
      "Defining aspect 1: give it a name.",
    ]);
  });

  it("wants a new value to have a name that isn't one of the aspect's values", () => {
    const withValues: PickedEntities = {
      ...picked,
      valuesOf: new Map([["550003", ["red", "Teal"]]]),
    };
    const check2 = (newValue: { name: string; definition: string }) =>
      new PhysicalObjectValidator().checkKindOfPhysicalObject(
        {
          ...payload,
          defining_aspects: [
            {
              name: "colour of a red car",
              aspect: "550003",
              value: null,
              newValue,
            },
          ],
        },
        withValues,
      ).errors;

    expect(check2({ name: "turquoise", definition: "" })).toEqual([]);
    expect(check2({ name: " ", definition: "" })).toEqual([
      "Defining aspect 1: give the new value a name.",
    ]);
    expect(check2({ name: "teal ", definition: "" })).toEqual([
      'Defining aspect 1: colour already has a value called "teal"; pick it instead.',
    ]);
  });

  it("wants intended functions to be occurrences and roles to be roles", () => {
    expect(
      check({ intended_functions: ["670024"], defining_roles: ["193426"] })
        .errors,
    ).toEqual([
      "Intended function 1: car is not a kind of occurrence.",
      "Defining role 1: transport is not a kind of role.",
    ]);
  });

  it("says which row still has an empty pick", () => {
    expect(
      check({
        defining_aspects: [
          {
            name: "colour of a red car",
            aspect: null,
            value: null,
            newValue: null,
          },
        ],
        defining_components: [{ part: null, perWhole: null, perPart: null }],
        intended_functions: [null],
        defining_roles: [null],
      }).errors,
    ).toEqual([
      "Defining aspect 1: pick the aspect.",
      "Defining aspect 1: pick its value.",
      "Defining part 1: pick the part, or remove the row.",
      "Intended function 1: pick the occurrence, or remove the row.",
      "Defining role 1: pick the role, or remove the row.",
    ]);
  });

  it("wants counts that make sense, with n for no maximum", () => {
    const part = (perWhole: any, perPart: any = null) =>
      check({
        defining_components: [{ part: "1000006814", perWhole, perPart }],
      }).errors;

    expect(part({ min: 0, max: "n" })).toEqual([]);
    expect(part({ min: 3, max: 2 })).toEqual([
      "Defining part 1, parts per whole: the minimum is more than the maximum.",
    ]);
    expect(part({ min: -1, max: 2 })).toEqual([
      "Defining part 1, parts per whole: the minimum must be a whole number, 0 or more.",
    ]);
    expect(part(null, { min: 0, max: 0 })).toEqual([
      'Defining part 1, wholes per part: the maximum must be a whole number, 1 or more, or "n".',
    ]);
  });
});

describe("physical object writer: checkModel", () => {
  const setup = () => {
    const archivist = {
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
        uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: ENTITIES[uid]?.[0] }],
        })),
      ),
      getEntitiesMetadata: jest.fn(async () => picked.metadata),
      getQualifications: jest.fn(async () => [
        { lh_object_uid: "551759", lh_object_name: "red" },
      ]),
      getQualificationNames: jest.fn(async (uid: Uid, vc: Uid[]) =>
        (await archivist.getQualifications(uid, vc)).map(
          (f: any) => f.lh_object_name,
        ),
      ),
    };
    const writer = new PhysicalObjectWriter(
      new PhysicalObjectValidator(),
      new NameReader(archivist as any),
      archivist as any,
    );
    return { writer, archivist };
  };

  it("looks up the picks' categories in the caller's collections", async () => {
    const { writer, archivist } = setup();

    const verdict = await writer.checkModel(
      { ...payload, defining_roles: [0] },
      { visibleCollections: ["1000000000"] },
    );

    expect(archivist.getEntitiesMetadata).toHaveBeenCalledWith(
      ["670024", "550003", "551759", "1000006814", "193426"],
      ["1000000000"],
    );
    expect(verdict.errors).toEqual([
      "Defining role 1: pick the role, or remove the row.",
    ]);
  });

  it("looks up the aspect's values when a row adds one", async () => {
    const { writer, archivist } = setup();

    const verdict = await writer.checkModel(
      {
        ...payload,
        defining_aspects: [
          {
            name: "colour of a red car",
            aspect: "550003",
            value: null,
            newValue: { name: "red", definition: "" },
          },
        ],
      },
      { visibleCollections: ["1000000000"] },
    );

    expect(archivist.getQualifications).toHaveBeenCalledWith("550003", [
      "1000000000",
    ]);
    expect(verdict.errors).toEqual([
      'Defining aspect 1: colour already has a value called "red"; pick it instead.',
    ]);
  });

  it("keeps the old validation for a model that isn't the payload", async () => {
    const { writer, archivist } = setup();

    await writer.checkModel(
      { nature: "individual", name: "my car" },
      { visibleCollections: ["1000000000"] },
    );

    expect(archivist.getEntitiesMetadata).not.toHaveBeenCalled();
  });
});
