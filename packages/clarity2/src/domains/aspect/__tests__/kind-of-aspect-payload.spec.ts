import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { AspectWriter } from "../definition/aspect.writer";
import { Uid } from "@relica/types";

// #1111: the Kind of Aspect form's payload becomes the new aspect kind's
// definition: one specialization per supertype (the library's partial/full
// split), its alternative names, and the values the form adds (1726).

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const QUALITY = "551008";
const PROPERTY = "551004";

const NAMES: Record<Uid, string> = {
  [QUALITY]: "quality",
  [PROPERTY]: "property",
  "790229": "aspect",
};

// The form's sample (docs/dev/modelling-expressions.md, #1111 fact spec).
const payload: PayloadOf<"kind-of-aspect"> = {
  modelType: "kind-of-aspect",
  uid: "1",
  name: "ripeness",
  nature: "kind",
  category: "aspect",
  definitions: [
    "that indicates how far a fruit has developed towards being ready to eat",
  ],
  supertypes: [QUALITY],
  values: [
    { name: "unripe", definition: "that is not yet ready to eat" },
    { name: "ripe", definition: "" },
  ],
  alt_names: { synonyms: ["degree of ripeness"], abbrevs: [], codes: [] },
  meta: { collection: COLLECTION },
};

const lookups: Uid[][] = [];
const writer = () =>
  new AspectWriter(
    {} as any,
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) => {
        lookups.push(uids);
        return uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: NAMES[uid] ?? `name of ${uid}` }],
        }));
      }),
    } as any),
    {} as any,
  );

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: [COLLECTION.uid],
};

const rows = (facts: any[]) =>
  facts.map((f) => ({
    lh: [f.lh_object_uid, f.lh_object_name],
    rel: [f.rel_type_uid, f.rel_type_name],
    rh: [f.rh_object_uid, f.rh_object_name],
    partial: f.partial_definition,
    full: f.full_definition,
  }));

describe("aspect writer: Kind of Aspect payload (#1111)", () => {
  it("writes the sample's facts: the specialization, the synonym and the values", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(rows(facts)).toEqual([
      {
        lh: ["1", "ripeness"],
        rel: ["1146", "is a specialization of"],
        rh: [QUALITY, "quality"],
        partial:
          "that indicates how far a fruit has developed towards being ready to eat",
        full: "is a quality that indicates how far a fruit has developed towards being ready to eat",
      },
      {
        lh: ["1", "degree of ripeness"],
        rel: ["1981", "is a synonym of"],
        rh: ["1", "ripeness"],
        partial: "",
        full: undefined,
      },
      {
        lh: ["2", "unripe"],
        rel: ["1726", "is a qualification of"],
        rh: ["1", "ripeness"],
        partial: "that is not yet ready to eat",
        full: "is a ripeness that is not yet ready to eat",
      },
      {
        lh: ["3", "ripe"],
        rel: ["1726", "is a qualification of"],
        rh: ["1", "ripeness"],
        partial: "",
        full: "",
      },
    ]);
    for (const fact of facts) {
      expect(fact).toMatchObject({
        collection_uid: COLLECTION.uid,
        collection_name: COLLECTION.name,
      });
    }
  });

  it("marks only the alternative names as proposed, as Kind of Physical Object does", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(facts.map((f) => f.approval_status)).toEqual([
      undefined,
      "proposed",
      undefined,
      undefined,
    ]);
  });

  it("writes one specialization per supertype, each with its own definition", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        supertypes: [QUALITY, PROPERTY],
        definitions: ["that is about fruit", "that can be observed"],
        values: [],
        alt_names: { synonyms: [], abbrevs: [], codes: [] },
      },
      options,
    );

    expect(rows(facts)).toEqual([
      {
        lh: ["1", "ripeness"],
        rel: ["1146", "is a specialization of"],
        rh: [QUALITY, "quality"],
        partial: "that is about fruit",
        full: "is a quality that is about fruit",
      },
      {
        lh: ["1", "ripeness"],
        rel: ["1146", "is a specialization of"],
        rh: [PROPERTY, "property"],
        partial: "that can be observed",
        full: "is a property that can be observed",
      },
    ]);
  });

  it("skips empty rows and looks up only the picked supertypes", async () => {
    lookups.length = 0;
    const facts = await writer().generateFacts(
      {
        ...payload,
        supertypes: [QUALITY, null],
        definitions: ["that is about fruit", ""],
        values: [
          { name: " ", definition: "that is nothing" },
          { name: "ripe", definition: "" },
        ],
        alt_names: { synonyms: [""], abbrevs: [], codes: [] },
      },
      options,
    );

    expect(lookups).toEqual([[QUALITY]]);
    expect(rows(facts).map((r) => [r.lh, r.rel[0], r.rh[0]])).toEqual([
      [["1", "ripeness"], "1146", QUALITY],
      [["2", "ripe"], "1726", "1"],
    ]);
  });

  it("refuses more values than there are temporary UIDs", async () => {
    const values = Array.from({ length: 99 }, (_, i) => ({
      name: `value ${i}`,
      definition: "",
    }));

    await expect(
      writer().generateFacts({ ...payload, values }, options),
    ).rejects.toThrow("at most 98 new values");
  });
});

describe("aspect writer: untagged models (#1247)", () => {
  // Qualify Information sent `type: "qualitative"` for a 1726 until it got
  // its own payload and writer (#1123); such a model is refused now.
  const untagged = {
    uid: "1",
    name: "confidential",
    nature: "kind",
    category: "aspect",
    type: "qualitative",
    supertypes: ["790229"],
    definitions: ["a sensitivity level"],
    meta: { collection: COLLECTION },
  };

  it("refuses an untagged kind of aspect in the preview's checks", async () => {
    const verdict = await writer().checkModel(untagged, options);
    expect(verdict.valid).toBe(false);
    expect(verdict.errors).toEqual([
      "A kind of aspect is written from the Kind of Aspect form's payload (modelType kind-of-aspect)",
    ]);
  });

  it("writes no facts for it", async () => {
    await expect(
      writer().generateFacts(untagged as any, options),
    ).rejects.toThrow("Kind of Aspect form's payload");
  });

  it("still refuses an untagged individual with its own message", () => {
    expect(
      writer().validateModel({ ...untagged, nature: "individual" }).errors,
    ).toEqual([expect.stringContaining("Individual Aspect form's payload")]);
  });
});

// Never called: it only has to fail to compile. If it ever compiles, ts-jest
// fails this spec on the unused directive below.
export function misspeltPayloadFailsToCompile(w: AspectWriter) {
  return w.generateFacts({
    ...payload,
    // @ts-expect-error the payload has `definitions`, not `definition`
    definition: ["x"],
  });
}
