import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { KindOfInformationWriter } from "../definition/kind-of-information.writer";
import {
  InformationValidator,
  PickedEntities,
} from "../shared/information.validator";
import { Uid } from "@relica/types";

// #1116: Clarity2 checks that a Kind of Information is a complete definition
// and that each pick is the kind of thing its field means. The verdict
// travels with the preview, and the form keeps Submit shut on it.

type Payload = PayloadOf<"kind-of-information">;

const payload: Payload = {
  modelType: "kind-of-information",
  uid: "1",
  name: "confidential report",
  nature: "kind",
  category: "information",
  definitions: ["that may be read only by the people it is addressed to"],
  supertypes: ["490220"],
  about: ["191535"],
  defining_aspects: [
    {
      name: "confidentiality of a confidential report",
      aspect: "790826",
      value: null,
      newValue: { name: "confidential", definition: "" },
    },
  ],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

const KIND = "kind";
const ENTITIES: Record<Uid, [string, string, string]> = {
  "970002": ["information", KIND, "information"],
  "490220": ["report", KIND, "information"],
  "970028": ["proposition", KIND, "information"],
  "493417": ["supplier's copy of a final drawing", KIND, "physical-object"],
  490592: ["vendor document", KIND, "role"],
  "790826": ["confidentiality", KIND, "aspect"],
  "970014": ["confidential information", "qualification", "information"],
  "191535": ["incident", KIND, "occurrence"],
  "670024": ["car", KIND, "physical-object"],
  "589197": ["hot", "qualification", "aspect"],
  "1000006001": ["police report 7", "individual", "information"],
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
  valuesOf: new Map([["790826", []]]),
};

const check = (p: Payload) =>
  new InformationValidator().checkKindOfInformation(p, picked);

describe("information validator: Kind of Information checks", () => {
  it("passes a complete definition", () => {
    expect(check(payload)).toEqual({ valid: true, errors: [], warnings: [] });
  });

  it("accepts information itself and a proposition as supertypes", () => {
    const { errors } = check({
      ...payload,
      supertypes: ["970002", "970028"],
      definitions: ["a", "b"],
    });
    expect(errors).toEqual([]);
  });

  it("needs a name and a supertype", () => {
    expect(
      check({ ...payload, name: " ", supertypes: [null], definitions: [""] })
        .errors,
    ).toEqual(["The information needs a name.", "Pick a supertype."]);
  });

  it("says what a wrong supertype is instead", () => {
    const { errors } = check({
      ...payload,
      supertypes: [
        "493417",
        "490592",
        "790826",
        "970014",
        "1000006001",
        "730000",
      ],
      definitions: ["a", "b", "c", "d", "e", "f"],
    });
    expect(errors).toEqual([
      "supplier's copy of a final drawing is a kind of physical object, not of information, so it can't be the supertype.",
      "vendor document is a kind of role, not of information, so it can't be the supertype.",
      "confidentiality is a kind of aspect, not of information, so it can't be the supertype.",
      "confidential information is a value, not a kind of information, so it can't be the supertype.",
      "police report 7 is not a kind of information, so it can't be the supertype.",
      "anything is not a kind of information, so it can't be the supertype.",
    ]);
  });

  it("asks for each supertype's definition", () => {
    const { errors } = check({
      ...payload,
      supertypes: ["490220", "970002"],
      definitions: [
        "that may be read only by the people it is addressed to",
        " ",
      ],
    });
    expect(errors).toEqual([
      "Give the definition: what makes it an information?",
    ]);
  });

  it("takes any kind or value as a subject, but not an individual or an empty row", () => {
    const { errors } = check({
      ...payload,
      about: ["191535", "670024", "589197", "730000", "1000006001", null],
    });
    expect(errors).toEqual([
      "police report 7 is an individual; say what kind of thing the information is about.",
      "About 6: pick what the information is about.",
    ]);
  });

  it("checks a defining aspect as Kind of Physical Object does", () => {
    const { errors } = check({
      ...payload,
      defining_aspects: [
        { name: "", aspect: "670024", value: "589197", newValue: null },
        { name: "x", aspect: "790826", value: null, newValue: null },
      ],
    });
    expect(errors).toEqual([
      "Defining aspect 1: car is not a kind of aspect.",
      "Defining aspect 1: give it a name.",
      "Defining aspect 2: pick its value.",
    ]);
  });
});

describe("kind of information writer: checkModel", () => {
  it("reads the picks' metadata and a new value's aspect values from the caller's collections", async () => {
    const getEntitiesMetadata = jest.fn(async () => picked.metadata);
    const getQualificationNames = jest.fn(async () => ["Confidential"]);
    const writer = new KindOfInformationWriter(
      new InformationValidator(),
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

    const result = await writer.checkModel(payload, {
      visibleCollections: ["1000000000"],
    });

    expect(getEntitiesMetadata).toHaveBeenCalledWith(
      ["490220", "191535", "790826"],
      ["1000000000"],
    );
    expect(getQualificationNames).toHaveBeenCalledWith("790826", [
      "1000000000",
    ]);
    expect(result.errors).toEqual([
      'Defining aspect 1: confidentiality already has a value called "confidential"; pick it instead.',
    ]);
  });

  it("refuses a model without the payload tag", async () => {
    const writer = new KindOfInformationWriter(
      new InformationValidator(),
      new NameReader({} as any),
      {} as any,
    );

    const result = await writer.checkModel(
      { nature: "kind", category: "information", name: "incident report" },
      { visibleCollections: [] },
    );

    expect(result).toEqual({
      valid: false,
      errors: [
        "A kind of information is written from the Kind of Information form's payload (modelType kind-of-information)",
      ],
      warnings: [],
    });
  });
});
