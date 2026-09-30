import { describe, it, expect, jest } from "@jest/globals";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { OccurrenceWriter } from "../definition/occurrence.writer";

// #1108: an occurrence's period is 4872 and its place is 5083, both written
// occurrence-first (see docs/dev/modelling-expressions.md). The Individual
// Occurrence form reaches OccurrenceWriter: it is registered before
// OccurrenceIndividualWriter and handles both natures (#1119).

const COLLECTION = { uid: 1000000000, name: "Marc's Facts" };

const model = {
  modelType: "individual-occurrence",
  uid: 1,
  name: "the jam session",
  nature: "individual",
  category: "occurrence",
  classifiers: [193671],
  classifierNames: ["occurrence"],
  period_of_occurrence: 1000006965,
  period_of_occurrence_name: "period·1787727600000",
  place_of_occurrence: 1000000500,
  place_of_occurrence_name: "the garage",
  alt_names: { synonyms: [], abbrevs: [], codes: [], inverses: [] },
  meta: { collection: COLLECTION },
};

const writer = () =>
  new OccurrenceWriter(
    { validateModel: () => ({ valid: true, errors: [] }) } as any,
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: number[]) =>
        uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: `name of ${uid}` }],
        })),
      ),
    } as any),
    {} as any,
  );

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: [COLLECTION.uid],
};

const triples = (facts: any[]) =>
  facts.map((f) => [
    f.lh_object_uid,
    f.rel_type_uid,
    f.rel_type_name,
    f.rh_object_uid,
    f.rh_object_name,
  ]);

describe("occurrence writer: period and place of an individual occurrence", () => {
  it("writes the period as 4872 and the place as 5083, occurrence first", async () => {
    const facts = await writer().generateFacts(model as any, options);

    expect(triples(facts)).toEqual([
      [1, 1225, "is classified as a", 193671, "occurrence"],
      [1, 4872, "occurs during", 1000006965, "period·1787727600000"],
      [1, 5083, "has as place of occurrence", 1000000500, "the garage"],
    ]);
  });

  it("writes neither when no period or place is given", async () => {
    const facts = await writer().generateFacts(
      {
        ...model,
        period_of_occurrence: null,
        place_of_occurrence: null,
      } as any,
      options,
    );

    expect(facts.map((f) => f.rel_type_uid)).toEqual([1225]);
  });
});
