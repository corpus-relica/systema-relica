import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { StateWriter } from "../definition/state.writer";
import { StateValidator, PickedEntities } from "../shared/state.validator";
import { Uid } from "@relica/types";

// #1115: Clarity2 checks that a Kind of State is a complete definition and
// that each pick is the kind of thing its field means. The verdict travels
// with the preview, and the form keeps Submit shut on it.

type Payload = PayloadOf<"kind-of-state">;

const payload: Payload = {
  modelType: "kind-of-state",
  uid: "1",
  name: "overheated state",
  nature: "kind",
  category: "state",
  definitions: ["in which a thing is hotter than it is designed to be"],
  supertypes: ["790552"],
  defining_aspects: [
    {
      name: "temperature of an overheated state",
      aspect: "550038",
      value: "589197",
      newValue: null,
    },
  ],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  "790123": ["state", KIND, "state"],
  "790552": ["thermal state", KIND, "state"],
  "190382": ["to be", KIND, "state"],
  "194407": ["washing", KIND, "occurrence"],
  "670024": ["car", KIND, "physical-object"],
  "5448": ["being in state", KIND, "relation"],
  "550038": ["temperature", KIND, "aspect"],
  "589197": ["hot", "qualification", "aspect"],
  900001: ["San Francisco - state", "individual", "state"],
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
  valuesOf: new Map([["550038", ["hot", "cold"]]]),
};

const check = (p: Payload) => new StateValidator().checkKindOfState(p, picked);

describe("state validator: Kind of State checks", () => {
  it("passes a complete definition", () => {
    expect(check(payload)).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("accepts state itself and the library's verbs as supertypes", () => {
    const { errors } = check({
      ...payload,
      supertypes: ["790123", "190382"],
      definitions: ["a", "b"],
    });
    expect(errors).toEqual([]);
  });

  it("needs a name and a supertype", () => {
    expect(
      check({ ...payload, name: " ", supertypes: [null], definitions: [""] })
        .errors,
    ).toEqual(["The state needs a name.", "Pick a supertype."]);
  });

  it("refuses an occurrence, and says what another wrong supertype is instead", () => {
    const { errors } = check({
      ...payload,
      supertypes: ["194407", "670024", "5448", "589197", "900001", "730000"],
      definitions: ["a", "b", "c", "d", "e", "f"],
    });
    expect(errors).toEqual([
      "washing is a kind of occurrence; a new kind of occurrence is made with Define Kind of Occurrence.",
      "car is a kind of physical object, not of state, so it can't be the supertype.",
      "being in state is a kind of relation, not of state, so it can't be the supertype.",
      "hot is a value, not a kind of state, so it can't be the supertype.",
      "San Francisco - state is not a kind of state, so it can't be the supertype.",
      "anything is not a kind of state, so it can't be the supertype.",
    ]);
  });

  it("asks for each supertype's definition", () => {
    const { errors } = check({
      ...payload,
      supertypes: ["790552", "790123"],
      definitions: [
        "in which a thing is hotter than it is designed to be",
        " ",
      ],
    });
    expect(errors).toEqual(["Give the definition: what makes it a state?"]);
  });

  it("checks a defining aspect as Kind of Physical Object does", () => {
    const { errors } = check({
      ...payload,
      defining_aspects: [
        { name: "", aspect: "670024", value: "589197", newValue: null },
        {
          name: "temperature of an overheated state",
          aspect: "550038",
          value: null,
          newValue: { name: "Hot", definition: "" },
        },
        { name: "x", aspect: "550038", value: null, newValue: null },
      ],
    });
    expect(errors).toEqual([
      "Defining aspect 1: car is not a kind of aspect.",
      "Defining aspect 1: give it a name.",
      'Defining aspect 2: temperature already has a value called "Hot"; pick it instead.',
      "Defining aspect 3: pick its value.",
    ]);
  });
});

describe("state writer: checkModel", () => {
  it("reads the picks' metadata and a new value's aspect values from the caller's collections", async () => {
    const getEntitiesMetadata = jest.fn(async () => picked.metadata);
    const getQualificationNames = jest.fn(async () => ["hot"]);
    const writer = new StateWriter(
      new StateValidator(),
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
            name: "temperature of an overheated state",
            aspect: "550038",
            value: null,
            newValue: { name: "hot", definition: "" },
          },
        ],
      },
      { visibleCollections: ["1000000000"] },
    );

    expect(getEntitiesMetadata).toHaveBeenCalledWith(
      ["790552", "550038"],
      ["1000000000"],
    );
    expect(getQualificationNames).toHaveBeenCalledWith("550038", [
      "1000000000",
    ]);
    expect(result.errors).toEqual([
      'Defining aspect 1: temperature already has a value called "hot"; pick it instead.',
    ]);
  });

  it("refuses a model without the payload tag", async () => {
    const writer = new StateWriter(
      new StateValidator(),
      new NameReader({} as any),
      {} as any,
    );

    const result = await writer.checkModel(
      { nature: "kind", category: "state", name: "door state" },
      { visibleCollections: [] },
    );

    expect(result).toEqual({
      valid: false,
      errors: [
        "A kind of state is written from the Kind of State form's payload (modelType kind-of-state)",
      ],
      warnings: [],
    });
  });
});
