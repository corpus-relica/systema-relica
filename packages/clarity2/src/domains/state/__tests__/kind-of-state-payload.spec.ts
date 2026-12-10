import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { StateWriter } from "../definition/state.writer";
import { Uid } from "@relica/types";

// #1115: the Kind of State form's payload is the definition model of a kind
// of state, written as docs/dev/modelling-expressions.md and the fact spec
// on #1115 give it: exact relation UIDs, names from the caller's
// collections.

const COLLECTION = { uid: "1000000000", name: "Marc's Facts" };
const SCOPE = [COLLECTION.uid, "132042"];

const NAMES: Record<Uid, string> = {
  "790123": "state",
  "790552": "thermal state",
  "550038": "temperature",
  "589197": "hot",
  "4289": "intrinsic aspect",
};

type Payload = PayloadOf<"kind-of-state">;

const noNames = { synonyms: [], abbrevs: [], codes: [] };

const doorState: Payload = {
  modelType: "kind-of-state",
  uid: "1",
  name: "door state",
  nature: "kind",
  category: "state",
  definitions: ["that a door is in with respect to being open or closed"],
  supertypes: ["790123"],
  defining_aspects: [],
  alt_names: { ...noNames, synonyms: ["state of a door"] },
  meta: { collection: COLLECTION },
};

const overheatedState: Payload = {
  ...doorState,
  name: "overheated state",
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
  const writer = new StateWriter(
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

describe("state writer: Kind of State payload", () => {
  it("writes the door state fact spec: the definition and a synonym", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(doorState, options);

    expect(facts.map(triple)).toEqual([
      ["1", "door state", "1146", "is a specialization of", "790123", "state"],
      ["1", "state of a door", "1981", "is a synonym of", "1", "door state"],
    ]);
    expect(facts[0]).toMatchObject({
      partial_definition:
        "that a door is in with respect to being open or closed",
      full_definition:
        "is a state that a door is in with respect to being open or closed",
    });
    expect(facts[1].partial_definition).toBe("");
    expect(facts[1].full_definition).toBeUndefined();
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
    ]);
  });

  it("writes the overheated state fact spec: the defining aspect as Kind of Physical Object writes it", async () => {
    const { writer, archivist } = setup();
    const facts = await writer.generateFacts(overheatedState, options);

    expect(facts.map(triple)).toEqual([
      [
        "1",
        "overheated state",
        "1146",
        "is a specialization of",
        "790552",
        "thermal state",
      ],
      [
        "790552",
        "thermal state",
        "5652",
        "has subtypes that have as discriminating aspect a",
        "550038",
        "temperature",
      ],
      [
        "2",
        "temperature of an overheated state",
        "1146",
        "is a specialization of",
        "4289",
        "intrinsic aspect",
      ],
      [
        "1",
        "overheated state",
        "5738",
        "has by definition as possible intrinsic aspect a",
        "2",
        "temperature of an overheated state",
      ],
      [
        "550038",
        "temperature",
        "5343",
        "can by definition possibly play a role as a",
        "2",
        "temperature of an overheated state",
      ],
      [
        "2",
        "temperature of an overheated state",
        "5283",
        "is by definition qualified as",
        "589197",
        "hot",
      ],
    ]);
    expect(facts[0]).toMatchObject({
      partial_definition:
        "in which a thing is hotter than it is designed to be",
      full_definition:
        "is a thermal state in which a thing is hotter than it is designed to be",
    });
    expect(facts[2]).toMatchObject({
      partial_definition: "that is the temperature of an overheated state",
      full_definition:
        "is an intrinsic aspect that is the temperature of an overheated state",
    });
    for (const f of facts.filter((_, i) => i !== 0 && i !== 2)) {
      expect(f.partial_definition).toBe("");
    }
    expect(archivist.getFactsWithExactRelation).toHaveBeenCalledWith(
      "790552",
      "5652",
      SCOPE,
    );
  });

  it("doesn't repeat the discriminating aspect a supertype already has", async () => {
    const { writer } = setup([{ rh_object_uid: "550038" }]);
    const facts = await writer.generateFacts(overheatedState, options);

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
        ...overheatedState,
        defining_aspects: [
          {
            name: "temperature of an overheated state",
            aspect: "550038",
            value: null,
            newValue: {
              name: "too hot",
              definition: "that is above the design temperature",
            },
          },
        ],
      },
      options,
    );

    expect(facts.slice(-2).map(triple)).toEqual([
      [
        "3",
        "too hot",
        "1726",
        "is a qualification of",
        "550038",
        "temperature",
      ],
      [
        "2",
        "temperature of an overheated state",
        "5283",
        "is by definition qualified as",
        "3",
        "too hot",
      ],
    ]);
    expect(facts[facts.length - 2]).toMatchObject({
      partial_definition: "that is above the design temperature",
      full_definition: "is a temperature that is above the design temperature",
    });
  });

  it("writes one specialization per supertype, each with its own definition", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...doorState,
        supertypes: ["790123", "790552"],
        definitions: [
          "that a door is in with respect to being open or closed",
          "of a door's temperature",
        ],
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
        "790123",
        "that a door is in with respect to being open or closed",
        "is a state that a door is in with respect to being open or closed",
      ],
      [
        "790552",
        "of a door's temperature",
        "is a thermal state of a door's temperature",
      ],
    ]);
  });

  it("writes every alternative name, trimmed, with no definition and no inverses", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...doorState,
        alt_names: {
          synonyms: [" state of a door "],
          abbrevs: ["DS", "  "],
          codes: ["D-7"],
        },
      },
      options,
    );

    expect(facts.slice(1).map(triple)).toEqual([
      ["1", "state of a door", "1981", "is a synonym of", "1", "door state"],
      ["1", "DS", "1982", "is an abbreviation of", "1", "door state"],
      ["1", "D-7", "1983", "is a code for", "1", "door state"],
    ]);
    for (const f of facts.slice(1)) expect(f.partial_definition).toBe("");
  });

  it("skips empty rows and names only what it writes", async () => {
    const { writer, getDefinitiveFactsBatch } = setup();
    const facts = await writer.generateFacts(
      {
        ...doorState,
        supertypes: ["790123", null],
        definitions: [
          "that a door is in with respect to being open or closed",
          "",
        ],
        defining_aspects: [
          { name: "", aspect: null, value: null, newValue: null },
        ],
        alt_names: noNames,
      },
      options,
    );

    expect(facts.map((f) => f.rel_type_uid)).toEqual(["1146"]);
    expect(
      getDefinitiveFactsBatch.mock.calls.flatMap(([uids]) => uids),
    ).toEqual(["790123"]);
  });

  it("refuses a kind of state without the payload tag", async () => {
    const { writer } = setup();
    const { modelType: _tag, ...untagged } = doorState;

    await expect(
      writer.generateFacts(untagged as any, options),
    ).rejects.toThrow(
      "A kind of state is written from the Kind of State form's payload",
    );
  });
});
