import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { KindOfInformationWriter } from "../definition/kind-of-information.writer";
import { Uid } from "@relica/types";

// #1116: the Kind of Information form's payload is the definition model of a
// kind of information, written as docs/dev/modelling-expressions.md and the
// fact spec on #1116 give it: exact relation UIDs, names from the caller's
// collections, and what it is about written information first, the way the
// library stores it (5620, D2 revised).

const COLLECTION = { uid: "1000000000", name: "Marc's Facts" };
const SCOPE = [COLLECTION.uid, "132042"];

const NAMES: Record<Uid, string> = {
  "490220": "report",
  "910003": "record",
  "191535": "incident",
  "192555": "event",
  "790826": "confidentiality",
  "4289": "intrinsic aspect",
};

type Payload = PayloadOf<"kind-of-information">;

const noNames = { synonyms: [], abbrevs: [], codes: [] };

const incidentReport: Payload = {
  modelType: "kind-of-information",
  uid: "1",
  name: "incident report",
  nature: "kind",
  category: "information",
  definitions: [
    "that describes an incident: what happened, and what was done about it",
  ],
  supertypes: ["490220"],
  about: ["191535"],
  defining_aspects: [],
  alt_names: { ...noNames, synonyms: ["incident record"] },
  meta: { collection: COLLECTION },
};

const confidentialReport: Payload = {
  ...incidentReport,
  name: "confidential report",
  definitions: ["that may be read only by the people it is addressed to"],
  about: [],
  defining_aspects: [
    {
      name: "confidentiality of a confidential report",
      aspect: "790826",
      value: null,
      newValue: {
        name: "confidential",
        definition:
          "that restricts reading to the people something is meant for",
      },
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
  const writer = new KindOfInformationWriter(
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

describe("kind of information writer: Kind of Information payload", () => {
  it("writes the incident report fact spec: the definition, a synonym and what it is about, information first", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(incidentReport, options);

    expect(facts.map(triple)).toEqual([
      [
        "1",
        "incident report",
        "1146",
        "is a specialization of",
        "490220",
        "report",
      ],
      [
        "1",
        "incident record",
        "1981",
        "is a synonym of",
        "1",
        "incident report",
      ],
      [
        "1",
        "incident report",
        "5620",
        "is by definition information about a",
        "191535",
        "incident",
      ],
    ]);
    expect(facts[0]).toMatchObject({
      partial_definition:
        "that describes an incident: what happened, and what was done about it",
      full_definition:
        "is a report that describes an incident: what happened, and what was done about it",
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

  it("writes the confidential report fact spec: the defining aspect with a new value, as Kind of Physical Object writes it", async () => {
    const { writer, archivist } = setup();
    const facts = await writer.generateFacts(confidentialReport, options);

    expect(facts.map(triple)).toEqual([
      [
        "1",
        "confidential report",
        "1146",
        "is a specialization of",
        "490220",
        "report",
      ],
      [
        "490220",
        "report",
        "5652",
        "has subtypes that have as discriminating aspect a",
        "790826",
        "confidentiality",
      ],
      [
        "2",
        "confidentiality of a confidential report",
        "1146",
        "is a specialization of",
        "4289",
        "intrinsic aspect",
      ],
      [
        "1",
        "confidential report",
        "5738",
        "has by definition as possible intrinsic aspect a",
        "2",
        "confidentiality of a confidential report",
      ],
      [
        "790826",
        "confidentiality",
        "5343",
        "can by definition possibly play a role as a",
        "2",
        "confidentiality of a confidential report",
      ],
      [
        "3",
        "confidential",
        "1726",
        "is a qualification of",
        "790826",
        "confidentiality",
      ],
      [
        "2",
        "confidentiality of a confidential report",
        "5283",
        "is by definition qualified as",
        "3",
        "confidential",
      ],
    ]);
    expect(facts[0]).toMatchObject({
      partial_definition:
        "that may be read only by the people it is addressed to",
      full_definition:
        "is a report that may be read only by the people it is addressed to",
    });
    expect(facts[2]).toMatchObject({
      partial_definition:
        "that is the confidentiality of a confidential report",
      full_definition:
        "is an intrinsic aspect that is the confidentiality of a confidential report",
    });
    expect(facts[5]).toMatchObject({
      partial_definition:
        "that restricts reading to the people something is meant for",
      full_definition:
        "is a confidentiality that restricts reading to the people something is meant for",
    });
    for (const i of [1, 3, 4, 6]) expect(facts[i].partial_definition).toBe("");
    expect(archivist.getFactsWithExactRelation).toHaveBeenCalledWith(
      "490220",
      "5652",
      SCOPE,
    );
  });

  it("doesn't repeat the discriminating aspect a supertype already has", async () => {
    const { writer } = setup([{ rh_object_uid: "790826" }]);
    const facts = await writer.generateFacts(confidentialReport, options);

    expect(facts.map((f) => f.rel_type_uid)).toEqual([
      "1146",
      "1146",
      "5738",
      "5343",
      "1726",
      "5283",
    ]);
  });

  it("writes one fact per subject, each information first, a repeated one once", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...incidentReport,
        about: ["191535", "192555", "191535"],
        alt_names: noNames,
      },
      options,
    );

    expect(facts.slice(1).map(triple)).toEqual([
      [
        "1",
        "incident report",
        "5620",
        "is by definition information about a",
        "191535",
        "incident",
      ],
      [
        "1",
        "incident report",
        "5620",
        "is by definition information about a",
        "192555",
        "event",
      ],
    ]);
  });

  it("writes one specialization per supertype, each with its own definition", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...incidentReport,
        supertypes: ["490220", "910003"],
        definitions: ["that describes an incident", "of an incident"],
        about: [],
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
        "490220",
        "that describes an incident",
        "is a report that describes an incident",
      ],
      ["910003", "of an incident", "is a record of an incident"],
    ]);
  });

  it("writes every alternative name, trimmed, with no definition and no inverses", async () => {
    const { writer } = setup();
    const facts = await writer.generateFacts(
      {
        ...incidentReport,
        about: [],
        alt_names: {
          synonyms: [" incident record "],
          abbrevs: ["IncR", "  "],
          codes: ["R-7"],
        },
      },
      options,
    );

    expect(facts.slice(1).map(triple)).toEqual([
      [
        "1",
        "incident record",
        "1981",
        "is a synonym of",
        "1",
        "incident report",
      ],
      ["1", "IncR", "1982", "is an abbreviation of", "1", "incident report"],
      ["1", "R-7", "1983", "is a code for", "1", "incident report"],
    ]);
    for (const f of facts.slice(1)) expect(f.partial_definition).toBe("");
  });

  it("skips empty rows and names only what it writes", async () => {
    const { writer, getDefinitiveFactsBatch } = setup();
    const facts = await writer.generateFacts(
      {
        ...incidentReport,
        supertypes: ["490220", null],
        definitions: ["that describes an incident", ""],
        about: [null],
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
    ).toEqual(["490220"]);
  });

  it("refuses a kind of information without the payload tag", async () => {
    const { writer } = setup();
    const { modelType: _tag, ...untagged } = incidentReport;

    await expect(
      writer.generateFacts(untagged as any, options),
    ).rejects.toThrow(
      "A kind of information is written from the Kind of Information form's payload",
    );
  });
});

// A misspelt field fails to compile: the writer takes the typed payload.
export function misspeltPayloadFailsToCompile(w: KindOfInformationWriter) {
  return w.generateFacts({
    ...incidentReport,
    // @ts-expect-error the payload has `about`, not `subjects`
    subjects: ["191535"],
  });
}
