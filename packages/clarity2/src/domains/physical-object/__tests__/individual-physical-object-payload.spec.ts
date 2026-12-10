import { describe, it, expect, jest } from "@jest/globals";
import {
  checkModellingPayload,
  isNumberUid,
  isTempUid,
  type PayloadOf,
  Uid,
} from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ModelTypeDetectorService } from "../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../orchestration/definition/validation/type.detector";
import { ModelType } from "../../../types/fact-generation.types";
import { PhysicalObjectWriter } from "../definition/physical-object.writer";
import { PhysicalObjectValidator } from "../shared/physical-object.validator";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../validation/model-validation.service";

// #1117: the Individual Physical Object form's payload becomes one object:
// classified under its kinds (the description in both columns), its
// synonyms, its aspects as Individual Aspect writes them (#1118) with the
// object as owner, its involvements occurrence first, and the wholes it is
// a part of (1190, part first).

type Payload = PayloadOf<"individual-physical-object">;

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const MOBILE_PHONE = "1000000001";
const COLOUR = "550003";
const BLUE = "551599";
const MASS = "550020";
const KG = "570039";
const CHAT = "1000000086";
const PARTICIPANT = "5644";
const COOK = "1000000257";
const DESK_SET = "1000000500";
const NAMES: Record<Uid, string> = {
  [MOBILE_PHONE]: "mobile phone",
  [COLOUR]: "colour",
  [BLUE]: "blue",
  [MASS]: "mass",
  [KG]: "kg",
  [CHAT]: "Phone chat, catchup",
  [PARTICIPANT]: "involvement as participant",
  [COOK]: "involvement as cook",
  [DESK_SET]: "Zephyr's desk set",
  "928236": "rational number with four decimals",
  "920245": "natural number",
};
// The numbers the caller already sees classified (MDR-003: a number's UID is
// its written value, #31).
const CLASSIFIED: Record<Uid, Uid[]> = { "#19E-2": ["928234"] };
// Forward phrases (6066) by relation; the cook has none.
const PHRASES: Record<Uid, { fact_uid: Uid; name: string }[]> = {
  [PARTICIPANT]: [{ fact_uid: "1001", name: "has as participant" }],
  "4761": [
    { fact_uid: "2003", name: "has as performer" },
    { fact_uid: "2001", name: "is performed by" },
  ],
};

// The #1117 fact spec's sample.
const payload: Payload = {
  modelType: "individual-physical-object",
  uid: "1",
  name: "Zephyr's phone",
  nature: "individual",
  category: "physical-object",
  kinds: [MOBILE_PHONE],
  description: "Zephyr's everyday phone",
  alt_names: { synonyms: ["Z-phone"], abbrevs: [], codes: [] },
  aspects: [
    {
      name: "Zephyr's phone-colour",
      kind: COLOUR,
      value: { mode: "quality", quality: BLUE, newQuality: null },
    },
    {
      name: "Zephyr's phone-mass",
      kind: MASS,
      value: { mode: "number", number: "0.19", unit: KG },
    },
  ],
  involvements: [{ occurrence: CHAT, relation: PARTICIPANT }],
  wholes: [DESK_SET],
  meta: { collection: COLLECTION },
};

const lookups: Uid[][] = [];
const phraseLookups: [Uid, Uid, Uid[]][] = [];
const writer = () =>
  new PhysicalObjectWriter(
    new PhysicalObjectValidator(),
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
      getValueKinds: jest.fn(async (uid: Uid) => CLASSIFIED[uid] ?? []),
      getFactsWithExactRelation: jest.fn(
        async (uid: Uid, rel: Uid, scope: Uid[]) => {
          phraseLookups.push([uid, rel, scope]);
          return (PHRASES[uid] ?? []).map((p) => ({
            fact_uid: p.fact_uid,
            lh_object_uid: uid,
            lh_object_name: p.name,
            rel_type_uid: "6066",
            rh_object_uid: uid,
          }));
        },
      ),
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
    f.rel_type_name,
    f.rh_object_uid,
    f.rh_object_name,
  ]);

describe("individual-physical-object writer (#1117)", () => {
  it("writes the sample's ten facts in order", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(triples(facts)).toEqual([
      [
        "1",
        "Zephyr's phone",
        "1225",
        "is classified as a",
        MOBILE_PHONE,
        "mobile phone",
      ],
      ["1", "Z-phone", "1981", "is a synonym of", "1", "Zephyr's phone"],
      [
        "2",
        "Zephyr's phone-colour",
        "1225",
        "is classified as a",
        COLOUR,
        "colour",
      ],
      [
        "1",
        "Zephyr's phone",
        "1727",
        "has aspect",
        "2",
        "Zephyr's phone-colour",
      ],
      ["2", "Zephyr's phone-colour", "5020", "is qualified as", BLUE, "blue"],
      ["3", "Zephyr's phone-mass", "1225", "is classified as a", MASS, "mass"],
      ["1", "Zephyr's phone", "1727", "has aspect", "3", "Zephyr's phone-mass"],
      [
        "3",
        "Zephyr's phone-mass",
        "5025",
        "maps on scale to",
        "#19E-2",
        "0.19",
      ],
      [
        CHAT,
        "Phone chat, catchup",
        PARTICIPANT,
        "has as participant",
        "1",
        "Zephyr's phone",
      ],
      [
        "1",
        "Zephyr's phone",
        "1190",
        "is a part of",
        DESK_SET,
        "Zephyr's desk set",
      ],
    ]);
    expect(facts[0]).toEqual({
      ...base,
      lh_object_uid: "1",
      lh_object_name: "Zephyr's phone",
      rel_type_uid: "1225",
      rel_type_name: "is classified as a",
      rh_object_uid: MOBILE_PHONE,
      rh_object_name: "mobile phone",
      partial_definition: "Zephyr's everyday phone",
      full_definition: "Zephyr's everyday phone",
    });
    expect(facts[1]).toMatchObject({
      partial_definition: "",
      approval_status: "proposed",
    });
    expect(facts[1].full_definition).toBeUndefined();
    expect(facts[7]).toMatchObject({ uom_uid: KG, uom_name: "kg" });
    expect(facts.every((f) => f.collection_uid === COLLECTION.uid)).toBe(true);
  });

  it("leaves both definition columns empty with no description, one 1225 per kind", async () => {
    const facts = await writer().generateFacts(
      { ...payload, kinds: [MOBILE_PHONE, "40018"], description: "  " },
      options,
    );
    const classifications = facts.filter(
      (f) => f.rel_type_uid === "1225" && f.lh_object_uid === "1",
    );
    expect(classifications.map((f) => f.rh_object_uid)).toEqual([
      MOBILE_PHONE,
      "40018",
    ]);
    expect(
      classifications.map((f) => [f.partial_definition, f.full_definition]),
    ).toEqual([
      ["", ""],
      ["", ""],
    ]);
  });

  it("gives each aspect, then its new value, the next temporary UID", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        aspects: [
          {
            name: "Zephyr's phone-colour",
            kind: COLOUR,
            value: {
              mode: "quality",
              quality: null,
              newQuality: {
                name: "teal",
                definition: "between green and blue",
              },
            },
          },
          {
            name: "Zephyr's phone-mass",
            kind: MASS,
            value: { mode: "number", number: "0.1875", unit: KG },
          },
        ],
      },
      options,
    );

    // a new number takes no temporary UID: its UID is its written value
    expect(
      triples(facts).filter(
        ([lh]) => (isTempUid(lh) && lh !== "1") || isNumberUid(lh),
      ),
    ).toEqual([
      [
        "2",
        "Zephyr's phone-colour",
        "1225",
        "is classified as a",
        COLOUR,
        "colour",
      ],
      ["3", "teal", "1726", "is a qualification of", COLOUR, "colour"],
      ["2", "Zephyr's phone-colour", "5020", "is qualified as", "3", "teal"],
      ["4", "Zephyr's phone-mass", "1225", "is classified as a", MASS, "mass"],
      [
        "#1875E-4",
        "0.1875",
        "1726",
        "is a qualification of",
        "928236",
        "rational number with four decimals",
      ],
      [
        "4",
        "Zephyr's phone-mass",
        "5025",
        "maps on scale to",
        "#1875E-4",
        "0.1875",
      ],
    ]);
    expect(facts.find((f) => f.lh_object_name === "teal")).toMatchObject({
      partial_definition: "between green and blue",
      full_definition: "is a colour between green and blue",
    });
  });

  it("adds a new number two aspects share once", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        aspects: [
          {
            name: "Zephyr's phone-width",
            kind: "550040",
            value: { mode: "number", number: "7", unit: null },
          },
          {
            name: "Zephyr's phone-depth",
            kind: "550041",
            value: { mode: "number", number: "7", unit: null },
          },
        ],
      },
      options,
    );

    expect(
      facts
        .filter((f) => f.rel_type_uid === "1726")
        .map((f) => f.lh_object_uid),
    ).toEqual(["#7"]);
    expect(
      facts
        .filter((f) => f.rel_type_uid === "5025")
        .map((f) => [f.lh_object_uid, f.rh_object_uid]),
    ).toEqual([
      ["2", "#7"],
      ["3", "#7"],
    ]);
  });

  it("reads an involvement with the relation's first forward phrase, or its name", async () => {
    phraseLookups.length = 0;
    const facts = await writer().generateFacts(
      {
        ...payload,
        aspects: [],
        wholes: [],
        involvements: [
          { occurrence: CHAT, relation: "4761" },
          { occurrence: CHAT, relation: COOK },
        ],
      },
      options,
    );

    expect(
      facts
        .filter((f) => f.lh_object_uid === CHAT)
        .map((f) => [f.rel_type_uid, f.rel_type_name, f.rh_object_uid]),
    ).toEqual([
      ["4761", "is performed by", "1"],
      [COOK, "involvement as cook", "1"],
    ]);
    // #1248: the readings take both phrase lists.
    expect(phraseLookups).toEqual([
      ["4761", "6066", [COLLECTION.uid]],
      ["4761", "1986", [COLLECTION.uid]],
      [COOK, "6066", [COLLECTION.uid]],
      [COOK, "1986", [COLLECTION.uid]],
    ]);
  });

  it("leaves out what isn't picked yet, so a half-filled form still previews", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        name: "Zephyr's phone",
        kinds: [null],
        alt_names: { synonyms: [""], abbrevs: [], codes: [] },
        aspects: [
          { name: "", kind: null, value: { mode: "none" } },
          {
            name: "Zephyr's phone-colour",
            kind: COLOUR,
            value: { mode: "quality", quality: null, newQuality: null },
          },
        ],
        involvements: [
          { occurrence: CHAT, relation: null },
          { occurrence: null, relation: PARTICIPANT },
        ],
        wholes: [null],
      },
      options,
    );

    expect(triples(facts)).toEqual([
      [
        "2",
        "Zephyr's phone-colour",
        "1225",
        "is classified as a",
        COLOUR,
        "colour",
      ],
      [
        "1",
        "Zephyr's phone",
        "1727",
        "has aspect",
        "2",
        "Zephyr's phone-colour",
      ],
    ]);
  });

  it("names the picks from the caller's collections", async () => {
    lookups.length = 0;
    await writer().generateFacts(payload, options);
    expect(lookups).toHaveLength(1);
    expect([...lookups[0]].sort()).toEqual(
      [
        MOBILE_PHONE,
        COLOUR,
        BLUE,
        MASS,
        KG,
        CHAT,
        PARTICIPANT,
        DESK_SET,
      ].sort(),
    );
  });

  it("refuses an untagged individual physical object", async () => {
    const untagged = { name: "Zephyr's phone", nature: "individual" } as any;
    expect(writer().validateModel(untagged)).toMatchObject({ valid: false });
    await expect(writer().generateFacts(untagged, options)).rejects.toThrow(
      /Individual Physical Object form's payload/,
    );
  });

  it("refuses more aspects than there are temporary UIDs", async () => {
    await expect(
      writer().generateFacts({ ...payload, uid: "98" }, options),
    ).rejects.toThrow(/temporary UIDs/);
  });

  it("is routed by its nature and category, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(payload)).toBe(
      ModelType.INDIVIDUAL_PHYSICAL_OBJECT,
    );
    expect(new TypeDetector().detectModelType(payload)).toBe(
      ModelType.INDIVIDUAL_PHYSICAL_OBJECT,
    );
    expect(writer().canHandle(ModelType.INDIVIDUAL_PHYSICAL_OBJECT)).toBe(true);
    expect(checkModellingPayload(payload)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ ...payload, roles: ["640118"] }),
    ).toMatchObject({ status: "invalid" });
    expect(
      checkModellingPayload({
        ...payload,
        alt_names: { ...payload.alt_names, inverses: ["is a phone of"] },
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
      // @ts-expect-error the field is `kinds`
      classifiers: [MOBILE_PHONE],
    };
    expect(misspelt).toBeDefined();
  });
});
