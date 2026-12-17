import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ModelTypeDetectorService } from "../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../orchestration/definition/validation/type.detector";
import { ModelType } from "../../../types/fact-generation.types";
import { AspectWriter } from "../definition/aspect.writer";
import { AspectValidator } from "../shared/aspect.validator";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../validation/model-validation.service";

// #1118: the Individual Aspect form's payload becomes one aspect of one
// individual, as addQualifiedAspect / addQuantitativeAspect write it: the
// aspect classified under its kind, possessed by its owner, and valued by a
// quality (5020) or a number (5025, the unit on the fact). A number's UID is
// its written value (MDR-003, #31), and its 1726 is written only when the
// caller sees none; a new quality is also a new value of the kind.

type Payload = PayloadOf<"individual-aspect">;

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const PHONE = "1000000099";
const MASS = "550020";
const KG = "570039";
const COLOUR = "550003";
const BLUE = "550004";
const NAMES: Record<Uid, string> = {
  [PHONE]: "Marc's phone",
  [MASS]: "mass",
  [KG]: "kg",
  [COLOUR]: "colour",
  [BLUE]: "blue",
  "928233": "rational number with one decimal",
  "928234": "rational number with two decimals",
  "928235": "rational number with three decimals",
  "920005": "integer number",
};
// The numbers the caller already sees classified, and as what.
const CLASSIFIED: Record<Uid, Uid[]> = {
  "#21E-2": ["928234"],
  "#0": ["920005"],
};

// The form's first sample (the #1118 fact spec).
const payload: Payload = {
  modelType: "individual-aspect",
  uid: "1",
  name: "Marc's phone-mass",
  nature: "individual",
  category: "aspect",
  kind: MASS,
  possessor: PHONE,
  value: { mode: "number", number: "0.21", unit: KG },
  meta: { collection: COLLECTION },
};

const lookups: Uid[][] = [];
const numberLookups: [Uid, Uid[]][] = [];
const writer = () =>
  new AspectWriter(
    new AspectValidator(),
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) => {
        lookups.push(uids);
        return uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: NAMES[uid] ?? `${uid}` }],
        }));
      }),
    } as any),
    {
      getValueKinds: jest.fn(async (uid: Uid, scope: Uid[]) => {
        numberLookups.push([uid, scope]);
        return CLASSIFIED[uid] ?? [];
      }),
    } as any,
  );

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: [COLLECTION.uid],
};

const base = {
  partial_definition: "",
  collection_uid: COLLECTION.uid,
  collection_name: COLLECTION.name,
};

const triples = (facts: any[]) =>
  facts.map((f) => [
    f.lh_object_uid,
    f.lh_object_name,
    f.rel_type_uid,
    f.rh_object_uid,
    f.rh_object_name,
  ]);

describe("individual-aspect writer (#1118)", () => {
  it("writes the number sample's three facts, the unit on the value's fact", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(facts).toEqual([
      {
        ...base,
        lh_object_uid: "1",
        lh_object_name: "Marc's phone-mass",
        rel_type_uid: "1225",
        rel_type_name: "is classified as a",
        rh_object_uid: MASS,
        rh_object_name: "mass",
        full_definition: "",
      },
      {
        ...base,
        lh_object_uid: PHONE,
        lh_object_name: "Marc's phone",
        rel_type_uid: "1727",
        rel_type_name: "has aspect",
        rh_object_uid: "1",
        rh_object_name: "Marc's phone-mass",
      },
      {
        ...base,
        lh_object_uid: "1",
        lh_object_name: "Marc's phone-mass",
        rel_type_uid: "5025",
        rel_type_name: "maps on scale to",
        rh_object_uid: "#21E-2",
        rh_object_name: "0.21",
        uom_uid: KG,
        uom_name: "kg",
      },
    ]);
  });

  it("writes a number by its UID, and its 1726 to the kind its writing gives when the caller sees none", async () => {
    numberLookups.length = 0;
    const facts = await writer().generateFacts(
      { ...payload, value: { mode: "number", number: "0.215", unit: KG } },
      options,
    );

    expect(numberLookups).toEqual([["#215E-3", [COLLECTION.uid]]]);
    expect(triples(facts)).toEqual([
      ["1", "Marc's phone-mass", "1225", MASS, "mass"],
      [PHONE, "Marc's phone", "1727", "1", "Marc's phone-mass"],
      [
        "#215E-3",
        "0.215",
        "1726",
        "928235",
        "rational number with three decimals",
      ],
      ["1", "Marc's phone-mass", "5025", "#215E-3", "0.215"],
    ]);
    expect(facts[2]).toMatchObject({
      rel_type_name: "is a qualification of",
      partial_definition: "",
      full_definition: "",
    });
  });

  it("keeps 0 as a value, and writes no unit when there is none", async () => {
    const facts = await writer().generateFacts(
      { ...payload, value: { mode: "number", number: "0", unit: null } },
      options,
    );

    const value = facts.find((f) => f.rel_type_uid === "5025");
    expect(value).toMatchObject({
      rh_object_uid: "#0",
      rh_object_name: "0",
    });
    expect(value).not.toHaveProperty("uom_uid");
    // the caller sees "0" classified already: no second 1726
    expect(facts.map((f) => f.rel_type_uid)).toEqual(["1225", "1727", "5025"]);
  });

  it.each([
    ["3.4", "#34E-1", "928233", "rational number with one decimal"],
    ["3.40", "#340E-2", "928234", "rational number with two decimals"],
  ])(
    "writes %p as %p, a value of %p: trailing zeros count",
    async (number, uid, kind, kindName) => {
      const facts = await writer().generateFacts(
        { ...payload, value: { mode: "number", number, unit: KG } },
        options,
      );
      expect(triples(facts).slice(2)).toEqual([
        [uid, number, "1726", kind, kindName],
        ["1", "Marc's phone-mass", "5025", uid, number],
      ]);
    },
  );

  it("writes the quality sample's four facts: a new quality, with the definition split", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        name: "Marc's phone-colour",
        kind: COLOUR,
        value: {
          mode: "quality",
          quality: null,
          newQuality: { name: " teal ", definition: "between green and blue" },
        },
      },
      options,
    );

    expect(triples(facts)).toEqual([
      ["1", "Marc's phone-colour", "1225", COLOUR, "colour"],
      [PHONE, "Marc's phone", "1727", "1", "Marc's phone-colour"],
      ["2", "teal", "1726", COLOUR, "colour"],
      ["1", "Marc's phone-colour", "5020", "2", "teal"],
    ]);
    expect(facts[2]).toMatchObject({
      partial_definition: "between green and blue",
      full_definition: "is a colour between green and blue",
    });
    expect(facts[3].rel_type_name).toBe("is qualified as");
  });

  it("points at an existing quality, with no new value", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        name: "Marc's phone-colour",
        kind: COLOUR,
        value: { mode: "quality", quality: BLUE, newQuality: null },
      },
      options,
    );

    expect(triples(facts)).toEqual([
      ["1", "Marc's phone-colour", "1225", COLOUR, "colour"],
      [PHONE, "Marc's phone", "1727", "1", "Marc's phone-colour"],
      ["1", "Marc's phone-colour", "5020", BLUE, "blue"],
    ]);
  });

  it("writes only the classification and the possession when there's no value", async () => {
    const facts = await writer().generateFacts(
      { ...payload, value: { mode: "none" } },
      options,
    );

    expect(facts.map((f) => f.rel_type_uid)).toEqual(["1225", "1727"]);
  });

  it("leaves out what isn't picked yet, so a half-filled form still previews", async () => {
    numberLookups.length = 0;
    const facts = await writer().generateFacts(
      {
        ...payload,
        kind: null,
        possessor: null,
        value: { mode: "number", number: "a lot", unit: null },
      },
      options,
    );

    expect(facts).toEqual([]);
    expect(numberLookups).toEqual([]);
  });

  it("names the picks from the caller's collections", async () => {
    lookups.length = 0;
    await writer().generateFacts(payload, options);

    expect(lookups).toEqual([[MASS, PHONE, KG]]);
  });

  it("refuses an untagged individual aspect", async () => {
    const untagged = { nature: "individual", name: "x", classifiers: [MASS] };
    await expect(
      writer().generateFacts(untagged as any, options),
    ).rejects.toThrow("Individual Aspect form's payload");
    expect(writer().validateModel(untagged).valid).toBe(false);
  });

  it("refuses an aspect UID that leaves no temporary UID for its value", async () => {
    await expect(
      writer().generateFacts({ ...payload, uid: "99" }, options),
    ).rejects.toThrow("temporary UID");
  });

  it("is routed by its nature and category, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(payload)).toBe(
      ModelType.INDIVIDUAL_ASPECT,
    );
    expect(new TypeDetector().detectModelType(payload)).toBe(
      ModelType.INDIVIDUAL_ASPECT,
    );
    expect(writer().canHandle(ModelType.INDIVIDUAL_ASPECT)).toBe(true);
    expect(checkModellingPayload(payload)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ ...payload, possessed_by: [PHONE] }),
    ).toMatchObject({ status: "invalid" });
    expect(
      checkModellingPayload({
        ...payload,
        value: { mode: "number", number: 0.21, unit: KG },
      }),
    ).toMatchObject({ status: "invalid" });
  });

  it("passes the gateway's structure check", () => {
    expect(
      new ModelValidator(new TypeDetector()).validateModel(payload),
    ).toMatchObject({ valid: true, errors: [] });
    expect(
      new ModelValidationService(new ModelTypeDetectorService()).validateModel(
        payload,
      ),
    ).toMatchObject({ valid: true, errors: [] });
  });

  it("fails to compile a misspelt field", () => {
    const misspelt: Payload = {
      ...payload,
      // @ts-expect-error the field is `possessor`
      possessed_by: PHONE,
    };
    expect(misspelt).toBeDefined();
  });
});
