import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { OccurrenceWriter } from "../definition/occurrence.writer";
import {
  OccurrenceValidator,
  PickedEntities,
} from "../shared/occurrence.validator";
import { Uid } from "@relica/types";

// #1114: Clarity2 checks that a Kind of Occurrence is a complete definition
// and that each pick is the kind of thing its field means. The verdict
// travels with the preview, and the form keeps Submit shut on it.

type Payload = PayloadOf<"kind-of-occurrence">;

const payload: Payload = {
  modelType: "kind-of-occurrence",
  uid: "1",
  name: "hydraulic lifting",
  nature: "kind",
  category: "occurrence",
  definitions: ["that is done by a hydraulic mechanism"],
  supertypes: ["193904"],
  defining_aspects: [
    {
      name: "operating principle of a hydraulic lifting",
      aspect: "790321",
      value: "911018",
      newValue: null,
    },
  ],
  defining_involvements: [{ relation: "5530", kind: "670024" }],
  alt_names: {
    synonyms: [],
    abbrevs: [],
    codes: [],
    noun_forms: [],
    active_forms: [],
  },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  "193904": ["lifting", KIND, "occurrence"],
  "194407": ["washing", KIND, "occurrence"],
  "790321": ["operating principle", KIND, "aspect"],
  "911018": ["hydraulic", "qualification", "aspect"],
  "670024": ["car", KIND, "physical-object"],
  "790123": ["state", KIND, "state"],
  "551759": ["red", "qualification", "aspect"],
  "900001": ["my car wash", "individual", "occurrence"],
  "730000": ["anything", KIND, "anything"],
};

const picked: PickedEntities = {
  names: new Map(Object.entries(ENTITIES).map(([uid, [name]]) => [uid, name])),
  metadata: new Map(
    Object.entries(ENTITIES).map(([uid, [, nature, category]]) => [
      uid,
      { nature, category },
    ]),
  ),
  valuesOf: new Map([["790321", ["hydraulic", "pneumatic"]]]),
};

const check = (p: Payload) =>
  new OccurrenceValidator().checkKindOfOccurrence(p, picked);

describe("occurrence validator: Kind of Occurrence checks", () => {
  it("passes a complete definition", () => {
    expect(check(payload)).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("needs a name and a supertype", () => {
    expect(
      check({ ...payload, name: " ", supertypes: [null], definitions: [""] })
        .errors,
    ).toEqual(["The occurrence needs a name.", "Pick a supertype."]);
  });

  it("says what a wrong supertype is instead", () => {
    const { errors } = check({
      ...payload,
      supertypes: ["670024", "790123", "551759", "730000"],
      definitions: ["a", "b", "c", "d"],
    });
    expect(errors).toEqual([
      "car is a kind of physical object, not of occurrence, so it can't be the supertype.",
      "state is a kind of state, not of occurrence, so it can't be the supertype.",
      "red is a value, not a kind of occurrence, so it can't be the supertype.",
      "anything is not a kind of occurrence, so it can't be the supertype.",
    ]);
  });

  it("asks for each supertype's definition", () => {
    const { errors } = check({
      ...payload,
      supertypes: ["193904", "194407"],
      definitions: ["that is done by a hydraulic mechanism", " "],
    });
    expect(errors).toEqual(["Give the definition: what makes it a washing?"]);
  });

  it("checks a defining aspect as Kind of Physical Object does", () => {
    const { errors } = check({
      ...payload,
      defining_aspects: [
        { name: "", aspect: "670024", value: "551759", newValue: null },
        {
          name: "operating principle of a hydraulic lifting",
          aspect: "790321",
          value: null,
          newValue: { name: "Pneumatic", definition: "" },
        },
        { name: "x", aspect: "790321", value: null, newValue: null },
      ],
    });
    expect(errors).toEqual([
      "Defining aspect 1: car is not a kind of aspect.",
      "Defining aspect 1: give it a name.",
      'Defining aspect 2: operating principle already has a value called "Pneumatic"; pick it instead.',
      "Defining aspect 3: pick its value.",
    ]);
  });

  it("needs each involvement's relation and a kind", () => {
    const { errors } = check({
      ...payload,
      defining_involvements: [
        { relation: null, kind: null },
        { relation: "4648", kind: "670024" },
        { relation: "5530", kind: "900001" },
        { relation: "5795", kind: "551759" },
      ],
    });
    expect(errors).toEqual([
      "Defining involvement 1: pick how it's involved, or remove the row.",
      "Defining involvement 1: pick what is involved, or remove the row.",
      'Defining involvement 2: relation 4648 is not one of the "by definition" involvements this form writes.',
      "Defining involvement 3: my car wash is an individual; a definition involves a kind.",
      "Defining involvement 4: red is a value; a definition involves a kind.",
    ]);
  });
});

describe("occurrence writer: checkModel", () => {
  it("reads the picks' metadata and a new value's aspect values from the caller's collections", async () => {
    const getEntitiesMetadata = jest.fn(async () => picked.metadata);
    const getQualificationNames = jest.fn(async () => ["hydraulic"]);
    const writer = new OccurrenceWriter(
      new OccurrenceValidator(),
      new NameReader({
        getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
          uids.map((uid) => ({
            uid,
            facts: [{ lh_object_name: ENTITIES[uid]?.[0] ?? `name of ${uid}` }],
          })),
        ),
      } as any),
      { getEntitiesMetadata, getQualificationNames } as any,
    );

    const result = await writer.checkModel(
      {
        ...payload,
        defining_aspects: [
          {
            name: "operating principle of a hydraulic lifting",
            aspect: "790321",
            value: null,
            newValue: { name: "hydraulic", definition: "" },
          },
        ],
      },
      { visibleCollections: ["1000000000"] },
    );

    expect(getEntitiesMetadata).toHaveBeenCalledWith(
      ["193904", "790321", "670024"],
      ["1000000000"],
    );
    expect(getQualificationNames).toHaveBeenCalledWith("790321", [
      "1000000000",
    ]);
    expect(result.errors).toEqual([
      'Defining aspect 1: operating principle already has a value called "hydraulic"; pick it instead.',
    ]);
  });

  it("refuses an untagged individual occurrence (#1119)", async () => {
    const validateModel = jest.fn(() => ({
      valid: true,
      errors: [],
      warnings: [],
    }));
    const writer = new OccurrenceWriter(
      { validateModel } as any,
      new NameReader({} as any),
      {} as any,
    );
    const individual = { name: "the jam session", nature: "individual" };

    expect(
      await writer.checkModel(individual, { visibleCollections: [] }),
    ).toMatchObject({
      valid: false,
      errors: [expect.stringMatching(/Individual Occurrence form's payload/)],
    });
    expect(validateModel).not.toHaveBeenCalled();
  });
});
