import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { NameWriter } from "../name.writer";
import { ModelTypeDetectorService } from "../../../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../../../orchestration/definition/validation/type.detector";
import { ModelValidator } from "../../../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../../../validation/model-validation.service";
import { ModelType } from "../../../../../types/fact-generation.types";

// #1194: Add Name gives a thing that already exists one more name: the thing
// on both sides, the name as the left-hand text, with the library's phrase
// for the relation. It refuses the thing's own name, a name the thing
// already has with that relation, an inverse on anything but a kind of
// relation, a noun or active form on anything but a kind of occurrence, and
// a language that isn't one.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const SCOPE = [COLLECTION.uid];

const RND = "190142"; // a kind
const COUNTRY = "571772"; // an individual
const PART_OF = "1190"; // a kind of relation
const TESTING = "190224"; // a kind of occurrence
const FRENCH = "910039";
const INTERNATIONAL = "589211";
const ENGLISH_TEXT = "1000000500"; // a piece of information, not a language

const NAMES: Record<Uid, string> = {
  [RND]: "research and development",
  [COUNTRY]: "AFN",
  [PART_OF]:
    "assembly relation of a part in a whole individual physical object",
  [TESTING]: "acceptance test",
  [FRENCH]: "French",
  [INTERNATIONAL]: "international",
  [ENGLISH_TEXT]: "English text",
  "1981": "synonym for a term for an object",
  "1982": "abbreviation for a term for an object",
  "1983": "code for a term for an object",
  "1984": "noun name for term for a kind of occurrence",
  "1985": "active name for a term for a kind of occurrence",
  "1986": "inverse for a term for an object",
  "6066": "base phrase for a term for a kind of relation",
  "5523": "symbol for a term for an object",
  "4691": "translation of a term for an object",
};

const METADATA: Record<Uid, { nature: string; category: string }> = {
  [RND]: { nature: "kind", category: "occurrence" },
  [COUNTRY]: { nature: "individual", category: "physical-object" },
  [PART_OF]: { nature: "kind", category: "relation" },
  [TESTING]: { nature: "kind", category: "occurrence" },
};

const nameFact = (fact_uid: Uid, thing: Uid, rel: Uid, text: string) => ({
  fact_uid,
  lh_object_uid: thing,
  lh_object_name: text,
  rel_type_uid: rel,
  rh_object_uid: thing,
  rh_object_name: NAMES[thing],
});

const FACTS = [
  nameFact("1192289", RND, "1982", "R&D"),
  nameFact("1192290", RND, "1981", "research & development"),
  {
    fact_uid: "1910443",
    lh_object_uid: FRENCH,
    lh_object_name: "French",
    rel_type_uid: "1726",
    rh_object_uid: "910035",
  },
];

/** Archivist with these names, natures and visible facts. */
const archivist = (facts: any[] = FACTS) => ({
  getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
    uids
      .filter((uid) => NAMES[uid])
      .map((uid) => ({ uid, facts: [{ lh_object_name: NAMES[uid] }] })),
  ),
  getEntitiesMetadata: jest.fn(
    async (uids: Uid[]) =>
      new Map(uids.filter((u) => METADATA[u]).map((u) => [u, METADATA[u]])),
  ),
  getFactsWithExactRelation: jest.fn(async (uid: Uid, rel: Uid) =>
    facts.filter((f) => f.lh_object_uid === uid && f.rel_type_uid === rel),
  ),
});
const writer = (a: any = archivist()) => new NameWriter(a);
const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: SCOPE,
};

const payload = (
  thing: Uid,
  relation: Uid,
  name: string,
  language: Uid | null = null,
): PayloadOf<"name"> => ({
  modelType: "name",
  thing,
  relation,
  name,
  language,
  meta: { collection: COLLECTION },
});
const ABBREVIATION = payload(RND, "1982", "RD");

const check = (p: unknown, a: any = archivist()) =>
  writer(a).checkModel(p, { visibleCollections: SCOPE });

const stored = (thing: Uid, rel: Uid, phrase: string, text: string) => ({
  lh_object_uid: thing,
  lh_object_name: text,
  rel_type_uid: rel,
  rel_type_name: phrase,
  rh_object_uid: thing,
  rh_object_name: NAMES[thing],
  partial_definition: "",
  full_definition: "",
  approval_status: "proposed",
  collection_uid: COLLECTION.uid,
  collection_name: COLLECTION.name,
});

describe("name writer (#1194)", () => {
  it("writes the name on the thing itself, with the relation's phrase", async () => {
    expect(await writer().generateFacts(ABBREVIATION, options)).toEqual([
      stored(RND, "1982", "is an abbreviation of", "RD"),
    ]);
  });

  it("writes each relation with the library's phrase", async () => {
    const phrase = async (relation: Uid, thing = RND) =>
      (await writer().generateFacts(payload(thing, relation, "x"), options))[0]
        .rel_type_name;

    expect(await phrase("1981")).toBe("is a synonym of");
    expect(await phrase("1983")).toBe("is a code for");
    expect(await phrase("1984", TESTING)).toBe("is a noun form of");
    expect(await phrase("1985", TESTING)).toBe("is an active form of");
    expect(await phrase("6066", PART_OF)).toBe("is a base phrase for");
    expect(await phrase("1986", PART_OF)).toBe("is an inverse phrase for");
    expect(await phrase("5523")).toBe("is a symbol for");
  });

  it("trims the name", async () => {
    expect(
      (await writer().generateFacts(payload(RND, "1982", "  RD "), options))[0]
        .lh_object_name,
    ).toBe("RD");
  });

  it("puts a picked language on the fact, and leaves English to Archivist", async () => {
    const [french] = await writer().generateFacts(
      payload(RND, "1981", "recherche et développement", FRENCH),
      options,
    );
    expect(french).toMatchObject({
      language_uid: FRENCH,
      language: "French",
    });

    const [english] = await writer().generateFacts(ABBREVIATION, options);
    expect(english).not.toHaveProperty("language_uid");
    expect(english).not.toHaveProperty("language");
  });

  it("writes nothing until the thing, one of the 8 relations and a name are given", async () => {
    const none = async (p: PayloadOf<"name">) =>
      writer().generateFacts(p, options);

    expect(await none(payload(null, "1982", "RD"))).toEqual([]);
    expect(await none(payload(RND, null, "RD"))).toEqual([]);
    expect(await none(payload(RND, "1982", "  "))).toEqual([]);
    expect(await none(payload(RND, "4691", "RD"))).toEqual([]);
  });

  it("refuses an untagged model", async () => {
    await expect(
      writer().generateFacts({ lh_object: {} } as any, options),
    ).rejects.toThrow("Add Name form's payload");
  });
});

describe("name checks (#1194)", () => {
  it("accepts a new name, looking everything up in the caller's collections", async () => {
    const a = archivist();
    expect(await check(ABBREVIATION, a)).toEqual({
      valid: true,
      errors: [],
      warnings: [],
    });
    expect(a.getDefinitiveFactsBatch).toHaveBeenCalledWith(
      expect.anything(),
      SCOPE,
    );
    expect(a.getEntitiesMetadata).toHaveBeenCalledWith([RND], SCOPE);
    expect(a.getFactsWithExactRelation).toHaveBeenCalledWith(
      RND,
      "1982",
      SCOPE,
    );
  });

  it("needs the thing, the kind of name and the name", async () => {
    expect((await check(payload(null, null, " "))).errors).toEqual([
      "Pick the thing to name.",
      "Pick the kind of name.",
      "Type the name.",
    ]);
  });

  it("offers only the 8 naming relations", async () => {
    expect((await check(payload(RND, "4691", "R and D"))).errors).toEqual([
      "translation of a term for an object (4691) isn't one of the names this form adds: a synonym, an abbreviation, a code, a noun form, an active form, a forward phrase, an inverse or a symbol.",
    ]);
  });

  it("refuses the thing's own name, ignoring case", async () => {
    expect(
      (await check(payload(RND, "1981", "Research and Development"))).errors,
    ).toEqual([
      '"Research and Development" is already research and development\'s name.',
    ]);
  });

  it("refuses a name the thing already has with that relation, ignoring case", async () => {
    expect((await check(payload(RND, "1982", "r&d"))).errors).toEqual([
      'research and development already has "R&D" as an abbreviation (fact 1192289).',
    ]);
  });

  it("takes the same text under another relation", async () => {
    expect((await check(payload(RND, "1981", "R&D"))).valid).toBe(true);
  });

  it("gives an inverse only to a kind of relation", async () => {
    expect((await check(payload(PART_OF, "1986", "has as part"))).valid).toBe(
      true,
    );
    expect(
      (await check(payload(RND, "1986", "is developed by"))).errors,
    ).toEqual([
      "An inverse is a name for a kind of relation, and research and development isn't one.",
    ]);
  });

  it("gives a forward phrase (6066) only to a kind of relation (#17)", async () => {
    expect((await check(payload(PART_OF, "6066", "is a piece of"))).valid).toBe(
      true,
    );
    expect((await check(payload(RND, "6066", "develops"))).errors).toEqual([
      "A forward phrase is a name for a kind of relation, and research and development isn't one.",
    ]);
  });

  it("gives a noun or active form only to a kind of occurrence", async () => {
    expect(
      (await check(payload(TESTING, "1985", "acceptance testing"))).valid,
    ).toBe(true);
    expect((await check(payload(COUNTRY, "1984", "afghani"))).errors).toEqual([
      "A noun form is a name for a kind of occurrence, and AFN isn't one.",
    ]);
    expect(
      (await check(payload(PART_OF, "1985", "assembling"))).errors,
    ).toEqual([
      `An active form is a name for a kind of occurrence, and ${NAMES[PART_OF]} isn't one.`,
    ]);
  });

  it("takes a natural language or international, and nothing else", async () => {
    expect((await check(payload(RND, "1981", "recherche", FRENCH))).valid).toBe(
      true,
    );
    expect(
      (await check(payload(COUNTRY, "1983", "971", INTERNATIONAL))).valid,
    ).toBe(true);
    expect(
      (await check(payload(RND, "1981", "recherche", ENGLISH_TEXT))).errors,
    ).toEqual([`English text (${ENGLISH_TEXT}) isn't a language.`]);
  });

  it("refuses a pick the caller can't see, without saying which reason", async () => {
    expect((await check(payload("999999999", "1982", "RD"))).errors).toEqual([
      "Can't use entity 999999999: it doesn't exist or isn't visible to you",
    ]);
  });

  it("reports an Archivist error rather than taking it for 'not there'", async () => {
    const a = {
      ...archivist(),
      getFactsWithExactRelation: jest.fn(async () => {
        throw new Error("Archivist is down");
      }),
    };

    expect((await check(ABBREVIATION, a)).errors).toEqual([
      "Archivist is down",
    ]);
  });

  it("refuses a model without the payload tag", async () => {
    expect(await check({ lh_object: {} })).toEqual({
      valid: false,
      errors: [
        "A name is written from the Add Name form's payload (modelType name)",
      ],
      warnings: [],
    });
  });
});

describe("name routing (#1194)", () => {
  it("is routed by its tag, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(ABBREVIATION)).toBe(
      ModelType.NAME,
    );
    expect(new TypeDetector().detectModelType(ABBREVIATION)).toBe(
      ModelType.NAME,
    );
    expect(writer().canHandle(ModelType.NAME)).toBe(true);
    expect(checkModellingPayload(ABBREVIATION)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ ...ABBREVIATION, language: "French" }),
    ).toMatchObject({ status: "invalid" });
  });

  it("passes the gateway's structure check, even with no name typed yet", () => {
    const empty = payload(RND, "1982", "");
    expect(
      new ModelValidator(new TypeDetector()).validateModel(empty),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
    expect(
      new ModelValidationService(new ModelTypeDetectorService()).validateModel(
        empty,
      ),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
  });
});
