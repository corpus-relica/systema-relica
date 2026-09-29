import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { AspectWriter } from "../definition/aspect.writer";

// #1106: the aspect writer reads the Kind of Aspect form's shared payload as
// typed, and writes the same facts the untyped path wrote for it.

const COLLECTION = { uid: 1000000000, name: "Marc's Facts" };

const payload: PayloadOf<"kind-of-aspect"> = {
  modelType: "kind-of-aspect",
  uid: 1,
  name: "hue",
  nature: "kind",
  category: "aspect",
  type: "standard",
  definitions: ["a colour attribute"],
  supertypes: [790229],
  supertypeNames: ["aspect"],
  alt_names: { synonyms: ["tint"], abbrevs: [], codes: ["H"], inverses: [] },
  meta: { collection: COLLECTION },
};

const writer = () =>
  new AspectWriter(
    {} as any,
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: number[]) =>
        uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: `name of ${uid}` }],
        })),
      ),
    } as any),
  );

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: [COLLECTION.uid],
};

const triples = (facts: any[]) =>
  facts.map((f) => [
    f.lh_object_uid,
    f.lh_object_name,
    f.rel_type_uid,
    f.rh_object_uid,
    f.rh_object_name,
    f.collection_uid,
    f.collection_name,
    f.partial_definition,
  ]);

describe("aspect writer: Kind of Aspect payload", () => {
  it("writes the supertype and alternative names to meta.collection", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(triples(facts)).toEqual([
      [
        1,
        "hue",
        1146,
        790229,
        "aspect",
        ...Object.values(COLLECTION),
        "a colour attribute",
      ],
      [
        1,
        "tint",
        1981,
        1,
        "hue",
        ...Object.values(COLLECTION),
        "'tint' is a synonym of 'hue'",
      ],
      [
        1,
        "H",
        1983,
        1,
        "hue",
        ...Object.values(COLLECTION),
        "'H' is a code for 'hue'",
      ],
    ]);
  });

  it("answers a valid verdict for its payload (content checks are #1111's)", () => {
    expect(writer().validateModel(payload)).toEqual({
      valid: true,
      errors: [],
      warnings: [],
    });
  });

  it("writes a qualitative aspect as a qualification (1726)", async () => {
    const facts = await writer().generateFacts(
      { ...payload, type: "qualitative" },
      options,
    );

    expect(facts[0]).toMatchObject({
      rel_type_uid: 1726,
      rel_type_name: "is a qualification of",
      rh_object_uid: 790229,
    });
  });

  it("names a supertype the payload leaves unnamed from the caller's collections", async () => {
    const facts = await writer().generateFacts(
      { ...payload, supertypeNames: [] },
      options,
    );

    expect(facts[0]).toMatchObject({ rh_object_name: "name of 790229" });
  });

  it("writes what the untyped path writes for the same fields", async () => {
    const { modelType, ...untagged } = payload;

    const typed = await writer().generateFacts(payload, options);
    const untyped = await writer().generateFacts(untagged as any, options);

    expect(typed).toEqual(untyped);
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
