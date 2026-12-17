import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { PhysicalObjectWriter } from "../definition/physical-object.writer";

// #1110: the Kind of Physical Object form's payload is the definition model
// of a kind, written as docs/dev/modelling-expressions.md and the fact spec
// on #1110 give it: exact relation UIDs, role-1 on the left, names from the
// caller's collections.

const COLLECTION = { uid: "1000000000", name: "Marc's Facts" };
const SCOPE = [COLLECTION.uid, "132042"];

const NAMES: Record<Uid, string> = {
  "670024": "car",
  "670122": "vehicle",
  "550003": "colour",
  "551759": "red",
  "4289": "intrinsic aspect",
  "1000006814": "Roof",
  "193426": "transport",
  "160170": "role",
};

const payload: PayloadOf<"kind-of-physical-object"> = {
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
    {
      part: "1000006814",
      perWhole: { min: 1, max: 1 },
      perPart: { min: 0, max: 1 },
    },
  ],
  intended_functions: ["193426"],
  defining_roles: [],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: COLLECTION },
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
  const writer = new PhysicalObjectWriter(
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

describe("physical object writer: Kind of Physical Object payload", () => {
  it("writes the definition model of the fact spec", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(payload, options);

    expect(facts.map(triple)).toEqual([
      ["1", "red car", "1146", "is a specialization of", "670024", "car"],
      [
        "670024",
        "car",
        "5652",
        "has subtypes that have as discriminating aspect a",
        "550003",
        "colour",
      ],
      [
        "2",
        "colour of a red car",
        "1146",
        "is a specialization of",
        "4289",
        "intrinsic aspect",
      ],
      [
        "1",
        "red car",
        "5738",
        "has by definition as possible intrinsic aspect a",
        "2",
        "colour of a red car",
      ],
      [
        "550003",
        "colour",
        "5343",
        "can by definition possibly play a role as a",
        "2",
        "colour of a red car",
      ],
      [
        "2",
        "colour of a red car",
        "5283",
        "is by definition qualified as",
        "551759",
        "red",
      ],
      [
        "1000006814",
        "Roof",
        "5519",
        "is by definition a possible part of a",
        "1",
        "red car",
      ],
      [
        "193426",
        "transport",
        "5536",
        "is by definition intended to be suitable for a",
        "1",
        "red car",
      ],
    ]);
    for (const f of facts) {
      expect(f).toMatchObject({
        collection_uid: COLLECTION.uid,
        collection_name: COLLECTION.name,
      });
    }
  });

  it("splits each definition as the library does", async () => {
    const { writer } = setup();
    const [kind, , possessed] = await writer.generateFacts(payload, options);

    expect(kind).toMatchObject({
      partial_definition: "of which its colour is red",
      full_definition: "is a car of which its colour is red",
    });
    expect(possessed).toMatchObject({
      partial_definition: "that is the colour of a red car",
      full_definition: "is an intrinsic aspect that is the colour of a red car",
    });
  });

  it("leaves the definition columns of the other facts empty", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(payload, options);

    for (const f of facts.filter((f) => f.rel_type_uid !== "1146")) {
      expect(f.partial_definition).toBe("");
      expect(f.full_definition).toBeUndefined();
    }
  });

  it("writes a part's counts on both sides: parts per whole, wholes per part", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(payload, options);

    expect(facts.find((f) => f.rel_type_uid === "5519")).toMatchObject({
      lh_object_uid: "1000006814",
      rh_object_uid: "1",
      lh_cardinalities: "1,1",
      rh_cardinalities: "0,1",
    });
  });

  it("leaves out a count that isn't given, and writes an open maximum as n", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...payload,
        defining_components: [
          {
            part: "1000006814",
            perWhole: { min: 2, max: "n" },
            perPart: null,
          },
        ],
      },
      options,
    );

    const part = facts.find((f) => f.rel_type_uid === "5519")!;
    expect(part.lh_cardinalities).toBe("2,n");
    expect(part).not.toHaveProperty("rh_cardinalities");
  });

  it("writes one specialization per supertype, each with its own definition", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...payload,
        supertypes: ["670024", "670122"],
        definitions: ["of which its colour is red"],
        defining_aspects: [],
      },
      options,
    );

    const specializations = facts.filter((f) => f.rel_type_uid === "1146");
    expect(specializations.map((f) => f.rh_object_uid)).toEqual([
      "670024",
      "670122",
    ]);
    expect(specializations.map((f) => f.partial_definition)).toEqual([
      "of which its colour is red",
      "",
    ]);
    expect(specializations[1].full_definition).toBe("");
  });

  it("looks up the supertype's discriminating aspects in the caller's collections", async () => {
    const { writer, archivist } = setup();
    await writer.generateFacts(payload, options);

    expect(archivist.getFactsWithExactRelation).toHaveBeenCalledWith(
      "670024",
      "5652",
      SCOPE,
    );
  });

  it("doesn't write a discriminating aspect the supertype already has", async () => {
    const { writer } = setup([
      {
        lh_object_uid: "670024",
        rel_type_uid: "5652",
        rh_object_uid: "550003",
      },
    ]);
    const facts = await writer.generateFacts(payload, options);

    expect(facts.some((f) => f.rel_type_uid === "5652")).toBe(false);
  });

  it("writes a discriminating aspect once, however many rows use it", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...payload,
        defining_aspects: [
          {
            name: "colour of a red car",
            aspect: "550003",
            value: "551759",
            newValue: null,
          },
          {
            name: "roof colour of a red car",
            aspect: "550003",
            value: "551759",
            newValue: null,
          },
        ],
      },
      options,
    );

    expect(facts.filter((f) => f.rel_type_uid === "5652")).toHaveLength(1);
    expect(
      facts
        .filter((f) => f.rel_type_uid === "5738")
        .map((f) => [f.rh_object_uid, f.rh_object_name]),
    ).toEqual([
      ["2", "colour of a red car"],
      ["3", "roof colour of a red car"],
    ]);
  });

  it("adds a new value to the aspect kind, then qualifies the aspect with it", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...payload,
        defining_aspects: [
          {
            name: "colour of a red car",
            aspect: "550003",
            value: null,
            newValue: {
              name: " teal ",
              definition: "that is between blue and green",
            },
          },
        ],
        defining_components: [],
        intended_functions: [],
      },
      options,
    );

    expect(facts.slice(2).map(triple)).toEqual([
      [
        "2",
        "colour of a red car",
        "1146",
        "is a specialization of",
        "4289",
        "intrinsic aspect",
      ],
      [
        "1",
        "red car",
        "5738",
        "has by definition as possible intrinsic aspect a",
        "2",
        "colour of a red car",
      ],
      [
        "550003",
        "colour",
        "5343",
        "can by definition possibly play a role as a",
        "2",
        "colour of a red car",
      ],
      ["3", "teal", "1726", "is a qualification of", "550003", "colour"],
      [
        "2",
        "colour of a red car",
        "5283",
        "is by definition qualified as",
        "3",
        "teal",
      ],
    ]);
    expect(facts.find((f) => f.rel_type_uid === "1726")).toMatchObject({
      partial_definition: "that is between blue and green",
      full_definition: "is a colour that is between blue and green",
    });
  });

  it("gives new values the temp UIDs after all the possessed aspects'", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...payload,
        defining_aspects: [
          {
            name: "colour of a red car",
            aspect: "550003",
            value: null,
            newValue: { name: "teal", definition: "" },
          },
          {
            name: "trim colour of a red car",
            aspect: "550003",
            value: "551759",
            newValue: null,
          },
        ],
      },
      options,
    );

    const qualifying = facts
      .filter((f) => f.rel_type_uid === "5283")
      .map((f) => [f.lh_object_uid, f.rh_object_uid]);
    expect(qualifying).toEqual([
      ["2", "4"],
      ["3", "551759"],
    ]);
    expect(facts.find((f) => f.rel_type_uid === "1726")).toMatchObject({
      lh_object_uid: "4",
      partial_definition: "",
      full_definition: "",
    });
  });

  it("fails the preview when the discriminating-aspect lookup fails", async () => {
    const { writer, archivist } = setup();
    archivist.getFactsWithExactRelation.mockRejectedValue(
      new Error("Archivist is down") as never,
    );

    await expect(writer.generateFacts(payload, options)).rejects.toThrow(
      "Archivist is down",
    );
  });

  it("skips rows whose picks are still empty", async () => {
    const { writer, getDefinitiveFactsBatch } = setup();
    const facts = await writer.generateFacts(
      {
        ...payload,
        supertypes: ["670024", null],
        defining_aspects: [
          {
            name: "colour of a red car",
            aspect: "550003",
            value: null,
            newValue: null,
          },
          { name: "", aspect: "550003", value: "551759", newValue: null },
        ],
        defining_components: [{ part: null, perWhole: null, perPart: null }],
        intended_functions: [null],
        defining_roles: [null],
      },
      options,
    );

    expect(facts.map((f) => f.rel_type_uid)).toEqual(["1146"]);
    const looked = (getDefinitiveFactsBatch.mock.calls as any[]).flatMap(
      ([uids]) => uids,
    );
    expect(looked).not.toContain(0);
  });

  it("writes a defining role kind first", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      { ...payload, defining_roles: ["160170"] },
      options,
    );

    expect(triple(facts[facts.length - 1])).toEqual([
      "1",
      "red car",
      "5343",
      "can by definition possibly play a role as a",
      "160170",
      "role",
    ]);
  });

  it("writes alternative names to meta.collection, with no definition (#1113)", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...payload,
        alt_names: {
          synonyms: ["crimson car"],
          abbrevs: [],
          codes: [],
        },
      },
      options,
    );

    expect(facts.find((f) => f.rel_type_uid === "1981")).toMatchObject({
      lh_object_uid: "1",
      lh_object_name: "crimson car",
      rh_object_uid: "1",
      partial_definition: "",
      collection_uid: COLLECTION.uid,
      collection_name: COLLECTION.name,
    });
  });

  it("takes no inverses: inverse phrases name relations (#1147)", () => {
    expect(checkModellingPayload(payload)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({
        ...payload,
        alt_names: { ...payload.alt_names, inverses: ["is a car of"] },
      }),
    ).toMatchObject({ status: "invalid" });
  });

  it("refuses a kind that doesn't come as the payload", async () => {
    const { writer } = setup();
    const { modelType, ...untagged } = payload;

    await expect(
      writer.generateFacts(untagged as any, options),
    ).rejects.toThrow("kind-of-physical-object");
  });
});

describe("physical object writer: untagged individuals (#1117)", () => {
  it("refuses one: individuals are written from the Individual Physical Object payload", async () => {
    const { writer } = setup();
    await expect(
      writer.generateFacts(
        {
          uid: "1",
          name: "my car",
          nature: "individual",
          category: "physical-object",
          classifiers: ["670024"],
        } as any,
        { ...options, collection: COLLECTION },
      ),
    ).rejects.toThrow(/Individual Physical Object form's payload/);
  });
});

// Never called: it only has to fail to compile. If it ever compiles, ts-jest
// fails this spec on the unused directive below.
export function misspeltPayloadFailsToCompile(w: PhysicalObjectWriter) {
  return w.generateFacts({
    ...payload,
    // @ts-expect-error the payload has `defining_aspects`, not `defining_aspect`
    defining_aspect: [],
  });
}
