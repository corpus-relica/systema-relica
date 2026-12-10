import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { OccurrenceWriter } from "../definition/occurrence.writer";
import { Uid } from "@relica/types";

// #1114: the Kind of Occurrence form's payload is the definition model of a
// kind of occurrence, written as docs/dev/modelling-expressions.md and the
// fact spec on #1114 give it: exact relation UIDs, the occurrence first,
// names from the caller's collections.

const COLLECTION = { uid: "1000000000", name: "Marc's Facts" };
const SCOPE = [COLLECTION.uid, "132042"];

const NAMES: Record<Uid, string> = {
  "194407": "washing",
  "193904": "lifting",
  "670024": "car",
  "990010": "person",
  "790321": "operating principle",
  "911018": "hydraulic",
  "4289": "intrinsic aspect",
};

type Payload = PayloadOf<"kind-of-occurrence">;

const noNames = {
  synonyms: [],
  abbrevs: [],
  codes: [],
  noun_forms: [],
  active_forms: [],
};

const carWashing: Payload = {
  modelType: "kind-of-occurrence",
  uid: "1",
  name: "car washing",
  nature: "kind",
  category: "occurrence",
  definitions: ["that removes dirt from a car"],
  supertypes: ["194407"],
  defining_aspects: [],
  defining_involvements: [{ relation: "5530", kind: "670024" }],
  alt_names: { ...noNames, noun_forms: ["car wash"] },
  meta: { collection: COLLECTION },
};

const hydraulicLifting: Payload = {
  ...carWashing,
  name: "hydraulic lifting",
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
  defining_involvements: [],
  alt_names: noNames,
};

function setup(existing5652: any[] = []) {
  const getDefinitiveFactsBatch = jest.fn(async (uids: Uid[]) =>
    uids.map((uid) => ({
      uid,
      facts: [{ lh_object_name: NAMES[uid] ?? `name of ${uid}` }],
    })),
  );
  const archivist = {
    getFactsWithExactRelation: jest.fn(async () => existing5652),
  };
  const writer = new OccurrenceWriter(
    { validateModel: () => ({ valid: true, errors: [], warnings: [] }) } as any,
    new NameReader({ getDefinitiveFactsBatch } as any),
    archivist as any,
  );
  return { writer, archivist, getDefinitiveFactsBatch };
}

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: SCOPE,
};

const triple = (f: any) => [
  f.lh_object_uid,
  f.lh_object_name,
  f.rel_type_uid,
  f.rel_type_name,
  f.rh_object_uid,
  f.rh_object_name,
];

describe("occurrence writer: Kind of Occurrence payload", () => {
  it("writes the car washing fact spec: the definition, a noun form, and the thing it concerns, occurrence first", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(carWashing, options);

    expect(facts.map(triple)).toEqual([
      [
        "1",
        "car washing",
        "1146",
        "is a specialization of",
        "194407",
        "washing",
      ],
      ["1", "car wash", "1984", "is a noun form of", "1", "car washing"],
      [
        "1",
        "car washing",
        "5530",
        "is by definition concerning a",
        "670024",
        "car",
      ],
    ]);
    expect(facts[0]).toMatchObject({
      partial_definition: "that removes dirt from a car",
      full_definition: "is a washing that removes dirt from a car",
    });
    for (const f of facts.slice(1)) {
      expect(f.partial_definition).toBe("");
      expect(f.full_definition).toBeUndefined();
    }
    for (const f of facts) {
      expect(f).toMatchObject({
        collection_uid: COLLECTION.uid,
        collection_name: COLLECTION.name,
      });
    }
    // Only the names are proposed; Archivist stores the rest as accepted.
    expect(facts.map((f) => f.approval_status)).toEqual([
      undefined,
      "proposed",
      undefined,
    ]);
  });

  it("writes the hydraulic lifting fact spec: the defining aspect as Kind of Physical Object writes it", async () => {
    const { writer, archivist } = setup();
    const facts = await writer.generateFacts(hydraulicLifting, options);

    expect(facts.map(triple)).toEqual([
      [
        "1",
        "hydraulic lifting",
        "1146",
        "is a specialization of",
        "193904",
        "lifting",
      ],
      [
        "193904",
        "lifting",
        "5652",
        "has subtypes that have as discriminating aspect a",
        "790321",
        "operating principle",
      ],
      [
        "2",
        "operating principle of a hydraulic lifting",
        "1146",
        "is a specialization of",
        "4289",
        "intrinsic aspect",
      ],
      [
        "1",
        "hydraulic lifting",
        "5738",
        "has by definition as possible intrinsic aspect a",
        "2",
        "operating principle of a hydraulic lifting",
      ],
      [
        "790321",
        "operating principle",
        "5343",
        "can by definition possibly play a role as a",
        "2",
        "operating principle of a hydraulic lifting",
      ],
      [
        "2",
        "operating principle of a hydraulic lifting",
        "5283",
        "is by definition qualified as",
        "911018",
        "hydraulic",
      ],
    ]);
    expect(facts[2]).toMatchObject({
      partial_definition:
        "that is the operating principle of a hydraulic lifting",
      full_definition:
        "is an intrinsic aspect that is the operating principle of a hydraulic lifting",
    });
    expect(archivist.getFactsWithExactRelation).toHaveBeenCalledWith(
      "193904",
      "5652",
      SCOPE,
    );
  });

  it("doesn't repeat the discriminating aspect a supertype already has", async () => {
    const { writer } = setup([{ rh_object_uid: "790321" }]);
    const facts = await writer.generateFacts(hydraulicLifting, options);

    expect(facts.map((f) => f.rel_type_uid)).toEqual([
      "1146",
      "1146",
      "5738",
      "5343",
      "5283",
    ]);
  });

  it("adds a new value as a qualification of the aspect kind", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...hydraulicLifting,
        defining_aspects: [
          {
            name: "operating principle of a hydraulic lifting",
            aspect: "790321",
            value: null,
            newValue: { name: "oil-hydraulic", definition: "that uses oil" },
          },
        ],
      },
      options,
    );

    expect(facts.slice(-2).map(triple)).toEqual([
      [
        "3",
        "oil-hydraulic",
        "1726",
        "is a qualification of",
        "790321",
        "operating principle",
      ],
      [
        "2",
        "operating principle of a hydraulic lifting",
        "5283",
        "is by definition qualified as",
        "3",
        "oil-hydraulic",
      ],
    ]);
    expect(facts[facts.length - 2]).toMatchObject({
      partial_definition: "that uses oil",
      full_definition: "is an operating principle that uses oil",
    });
  });

  it("writes one specialization per supertype, each with its own definition", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...carWashing,
        supertypes: ["194407", "193904"],
        definitions: ["that removes dirt from a car", "that lifts nothing"],
        defining_involvements: [],
        alt_names: noNames,
      },
      options,
    );

    expect(
      facts.map((f) => [
        f.rh_object_uid,
        f.partial_definition,
        f.full_definition,
      ]),
    ).toEqual([
      [
        "194407",
        "that removes dirt from a car",
        "is a washing that removes dirt from a car",
      ],
      ["193904", "that lifts nothing", "is a lifting that lifts nothing"],
    ]);
  });

  it("writes every involvement occurrence first with the phrase that reads that way", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...carWashing,
        defining_involvements: [
          { relation: "5530", kind: "670024" },
          { relation: "5531", kind: "990010" },
          { relation: "5750", kind: "670024" },
          { relation: "5758", kind: "670024" },
          { relation: "5795", kind: "670024" },
        ],
        alt_names: noNames,
      },
      options,
    );

    expect(facts.slice(1).map(triple)).toEqual([
      [
        "1",
        "car washing",
        "5530",
        "is by definition concerning a",
        "670024",
        "car",
      ],
      [
        "1",
        "car washing",
        "5531",
        "has by definition as possible performer a",
        "990010",
        "person",
      ],
      [
        "1",
        "car washing",
        "5750",
        "has by definition as possible facilitator a",
        "670024",
        "car",
      ],
      [
        "1",
        "car washing",
        "5758",
        "has by definition as possible mechanism a",
        "670024",
        "car",
      ],
      [
        "1",
        "car washing",
        "5795",
        "has by definition as output a",
        "670024",
        "car",
      ],
    ]);
  });

  it("writes every alternative name, trimmed, with no definition and no inverses", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...carWashing,
        defining_involvements: [],
        alt_names: {
          synonyms: [" auto washing "],
          abbrevs: ["CW"],
          codes: ["C-12"],
          noun_forms: ["car wash"],
          active_forms: ["washing a car", "  "],
        },
      },
      options,
    );

    expect(facts.slice(1).map(triple)).toEqual([
      ["1", "auto washing", "1981", "is a synonym of", "1", "car washing"],
      ["1", "CW", "1982", "is an abbreviation of", "1", "car washing"],
      ["1", "C-12", "1983", "is a code for", "1", "car washing"],
      ["1", "car wash", "1984", "is a noun form of", "1", "car washing"],
      [
        "1",
        "washing a car",
        "1985",
        "is an active form of",
        "1",
        "car washing",
      ],
    ]);
  });

  it("skips empty rows and names only what it writes", async () => {
    const { writer, getDefinitiveFactsBatch } = setup();
    const facts = await writer.generateFacts(
      {
        ...carWashing,
        supertypes: ["194407", null],
        definitions: ["that removes dirt from a car", ""],
        defining_aspects: [
          { name: "", aspect: null, value: null, newValue: null },
        ],
        defining_involvements: [
          { relation: "5530", kind: null },
          { relation: null, kind: "670024" },
          { relation: "4648", kind: "670024" },
        ],
        alt_names: noNames,
      },
      options,
    );

    expect(facts.map((f) => f.rel_type_uid)).toEqual(["1146"]);
    expect(
      getDefinitiveFactsBatch.mock.calls.flatMap(([uids]) => uids),
    ).toEqual(["194407"]);
  });

  it("refuses a kind of occurrence without the payload tag", async () => {
    const { writer } = setup();
    const { modelType: _tag, ...untagged } = carWashing;

    await expect(
      writer.generateFacts(untagged as any, options),
    ).rejects.toThrow(
      "A kind of occurrence is written from the Kind of Occurrence form's payload",
    );
  });
});
