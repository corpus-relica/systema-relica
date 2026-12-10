import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { BinaryFactWriter, orient } from "../binary-fact.writer";
import { relationReadings } from "../../../../core/entity/relation-readings";
import { ModelTypeDetectorService } from "../../../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../../../orchestration/definition/validation/type.detector";
import { ModelValidator } from "../../../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../../../validation/model-validation.service";
import { ModelType } from "../../../../../types/fact-generation.types";

// #1124: Create Binary Fact writes one fact, stored oriented (role 1 on the
// left): a forward reading as written, an inverse reading swapped with the
// relation's first forward phrase. It refuses the 1146, 1225, 1726 and 1980
// families and a fact that exists either way round.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const SCOPE = [COLLECTION.uid];

const POSTAL_AREA = "1000000110";
const OAKLAND = "1000000109";
const CALIFORNIA = "2700848";
const PART_OF = "1190";
const CHARGING = "194001";
const BATTERY = "730501";
const CONCERNING = "5530";

const NAMES: Record<Uid, string> = {
  [POSTAL_AREA]: "postal area 94610",
  [OAKLAND]: "Oakland",
  [CALIFORNIA]: "California",
  [PART_OF]:
    "assembly relation of a part in a whole individual physical object",
  [CHARGING]: "charging a battery",
  [BATTERY]: "battery",
  [CONCERNING]: "by definition being involved as concerned",
  "5020": "equality of an aspect to a qualitative aspect",
  "5277": "partial specialization of class",
  "5396": "by definition being a specified kind of physical object",
  "1982": "abbreviation for a term for an object",
  "1487": "connection between physical objects",
  "730044": "physical object",
};

/** Each relation's ancestors (the relation itself left out). */
const ANCESTORS: Record<Uid, Uid[]> = {
  [PART_OF]: ["1260", "5516", "2850"],
  [CONCERNING]: ["4649", "4648", "2850"],
  "5020": ["4703", "1287", "1225", "2850"],
  "5277": ["1146", "2850"],
  "5396": ["1726", "1146", "2850"],
  "1982": ["1980", "2850"],
  "1487": ["2850"],
  "730044": ["730000"],
};

const phrase = (fact_uid: Uid, rel: Uid, text: string, of: Uid) => ({
  fact_uid,
  lh_object_uid: of,
  lh_object_name: text,
  rel_type_uid: rel,
  rh_object_uid: of,
});

const PHRASES = [
  phrase("1004307", "6066", "is a part of", PART_OF),
  phrase("1007195", "6066", "is part of", PART_OF),
  phrase("1004235", "1986", "is an assembly of", PART_OF),
  phrase("1004617", "1986", "is a whole of", PART_OF),
  phrase("1007650", "1986", "has as part", PART_OF),
  phrase(
    "1009860",
    "6066",
    "is by definition intended as indergoer of a",
    CONCERNING,
  ),
  phrase("1009862", "1986", "is by definition concerning a", CONCERNING),
];

const OAKLAND_IN_CALIFORNIA = {
  fact_uid: "2000000212",
  lh_object_uid: OAKLAND,
  lh_object_name: "Oakland",
  rel_type_uid: PART_OF,
  rel_type_name: "is a part of",
  rh_object_uid: CALIFORNIA,
  rh_object_name: "California",
};

/** Archivist with these names, lineages and visible facts. */
const archivist = (facts: any[] = [...PHRASES, OAKLAND_IN_CALIFORNIA]) => ({
  getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) =>
    uids
      .filter((uid) => NAMES[uid])
      .map((uid) => ({ uid, facts: [{ lh_object_name: NAMES[uid] }] })),
  ),
  getAncestors: jest.fn(async (uid: Uid) => ANCESTORS[uid] ?? []),
  getFactsWithExactRelation: jest.fn(async (uid: Uid, rel: Uid) =>
    facts.filter((f) => f.lh_object_uid === uid && f.rel_type_uid === rel),
  ),
});
const writer = (a: any = archivist()) => new BinaryFactWriter(a);
const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: SCOPE,
};

const payload = (
  left: Uid,
  expression: string,
  right: Uid,
  relation = PART_OF,
): PayloadOf<"binary-fact"> => ({
  modelType: "binary-fact",
  left,
  relation,
  expression,
  right,
  meta: { collection: COLLECTION },
});
const PART = payload(POSTAL_AREA, "is a part of", CALIFORNIA);

const check = (p: unknown, a: any = archivist()) =>
  writer(a).checkModel(p, { visibleCollections: SCOPE });

const stored = (lh: Uid, rel: Uid, phraseText: string, rh: Uid) => ({
  lh_object_uid: lh,
  lh_object_name: NAMES[lh],
  rel_type_uid: rel,
  rel_type_name: phraseText,
  rh_object_uid: rh,
  rh_object_name: NAMES[rh],
  partial_definition: "",
  full_definition: "",
  collection_uid: COLLECTION.uid,
  collection_name: COLLECTION.name,
});

describe("binary fact writer (#1124)", () => {
  it("writes a forward reading as the author placed it", async () => {
    expect(await writer().generateFacts(PART, options)).toEqual([
      stored(POSTAL_AREA, PART_OF, "is a part of", CALIFORNIA),
    ]);
  });

  it("keeps the author's wording of a forward reading", async () => {
    expect(
      await writer().generateFacts(
        payload(POSTAL_AREA, "is part of", CALIFORNIA),
        options,
      ),
    ).toEqual([stored(POSTAL_AREA, PART_OF, "is part of", CALIFORNIA)]);
  });

  it("keeps the relation's name as written", async () => {
    expect(
      await writer().generateFacts(
        payload(POSTAL_AREA, NAMES[PART_OF], CALIFORNIA),
        options,
      ),
    ).toEqual([stored(POSTAL_AREA, PART_OF, NAMES[PART_OF], CALIFORNIA)]);
  });

  it("stores an inverse reading oriented, with the first forward phrase", async () => {
    expect(
      await writer().generateFacts(
        payload(CALIFORNIA, "has as part", POSTAL_AREA),
        options,
      ),
    ).toEqual([stored(POSTAL_AREA, PART_OF, "is a part of", CALIFORNIA)]);
  });

  it("writes a swapped-tag relation the library's way, occurrence first", async () => {
    const concerning = (left: Uid, text: string, right: Uid) =>
      writer().generateFacts(payload(left, text, right, CONCERNING), options);
    const libraryWay = [
      stored(CHARGING, CONCERNING, "is by definition concerning a", BATTERY),
    ];

    expect(
      await concerning(CHARGING, "is by definition concerning a", BATTERY),
    ).toEqual(libraryWay);
    expect(
      await concerning(
        BATTERY,
        "is by definition intended as indergoer of a",
        CHARGING,
      ),
    ).toEqual(libraryWay);
  });

  it("writes nothing until the three picks and an expression are given", async () => {
    for (const p of [
      payload(null, "is a part of", CALIFORNIA),
      payload(POSTAL_AREA, "is a part of", null),
      payload(POSTAL_AREA, "is a part of", CALIFORNIA, null),
      payload(POSTAL_AREA, "", CALIFORNIA),
      payload(POSTAL_AREA, "is near", CALIFORNIA),
    ]) {
      expect(await writer().generateFacts(p, options)).toEqual([]);
    }
  });

  it("refuses an untagged model", async () => {
    await expect(
      writer().generateFacts(
        { lh_object: { lh_object_uid: POSTAL_AREA } } as any,
        options,
      ),
    ).rejects.toThrow("Create Binary Fact form's payload");
  });
});

describe("orient (#1124)", () => {
  const readings = relationReadings(
    PART_OF,
    "assembly relation",
    ["is a part of", "is part of"],
    ["is a whole of", "has as part"],
  );

  it("sorts the name and synonyms as role 1 first, inverses as role 2 first", () => {
    expect(readings).toEqual({
      relation: PART_OF,
      name: "assembly relation",
      role1First: ["assembly relation", "is a part of", "is part of"],
      role2First: ["is a whole of", "has as part"],
      stored: 1,
      preferred: "is a part of",
    });
  });

  it("sorts a swapped-tag relation's inverse phrases as role 1 first", () => {
    expect(
      relationReadings(
        CONCERNING,
        "concerned",
        ["indergoer of"],
        ["concerning"],
      ),
    ).toEqual({
      relation: CONCERNING,
      name: "concerned",
      role1First: ["concerned", "concerning"],
      role2First: ["indergoer of"],
      stored: 1,
      preferred: "concerning",
    });
  });

  it("falls back to the relation's name when it has no forward phrase", () => {
    const named = relationReadings(
      "1487",
      "connection",
      [],
      ["is connected to"],
    );
    expect(orient("1", "is connected to", "2", named)).toEqual({
      lh: "2",
      phrase: "connection",
      rh: "1",
    });
  });

  it("is null for a text that isn't one of the relation's", () => {
    expect(orient("1", "is near", "2", readings)).toBeNull();
  });

  // #1248: 5138 is stored located first on purpose (role 2 on the left),
  // under its 1986 phrase on Gellish 2020 (#17); Create Binary Fact keeps
  // doing so.
  const located = relationReadings(
    "5138",
    "being located in a physical object",
    ["is a location that includes"],
    ["is located in"],
  );

  it("stores a 5138 fact located first, as written or swapped (#1248)", () => {
    expect(located.stored).toBe(2);
    expect(orient("1", "is located in", "2", located)).toEqual({
      lh: "1",
      phrase: "is located in",
      rh: "2",
    });
    expect(orient("2", "is a location that includes", "1", located)).toEqual({
      lh: "1",
      phrase: "is located in",
      rh: "2",
    });
  });

  it("keeps a subtype of 5138 located first too, given its kind (#1248)", () => {
    const residing = relationReadings(
      "1000006595",
      "residing in",
      ["is residence of"],
      [],
      "stored-role-2-first",
    );
    expect(orient("1", "residing in", "2", residing)).toEqual({
      lh: "1",
      phrase: "residing in",
      rh: "2",
    });
    expect(orient("2", "is residence of", "1", residing)).toEqual({
      lh: "1",
      phrase: "residing in",
      rh: "2",
    });
  });

  it("stores 4692 content first under its base phrase: it kept 2012's tags (#17)", () => {
    const contained = relationReadings(
      "4692",
      "containment of an individual physical object",
      ["is contained by"],
      ["is container of", "contains"],
    );
    expect(orient("vase", "contains", "keys", contained)).toEqual({
      lh: "keys",
      phrase: "is contained by",
      rh: "vase",
    });
  });

  it("matches an expression with stray spaces (#1248)", () => {
    expect(orient("1", "is a part of ", "2", readings)).toEqual({
      lh: "1",
      phrase: "is a part of",
      rh: "2",
    });
  });
});

describe("binary fact checks (#1124)", () => {
  it("accepts a new fact, looking everything up in the caller's collections", async () => {
    const a = archivist();
    expect(await check(PART, a)).toEqual({
      valid: true,
      errors: [],
      warnings: [],
    });
    expect(a.getDefinitiveFactsBatch).toHaveBeenCalledWith(
      [POSTAL_AREA, PART_OF, CALIFORNIA],
      SCOPE,
    );
    expect(a.getAncestors).toHaveBeenCalledWith(PART_OF, SCOPE);
    expect(a.getFactsWithExactRelation).toHaveBeenCalledWith(
      POSTAL_AREA,
      PART_OF,
      SCOPE,
    );
    expect(a.getFactsWithExactRelation).toHaveBeenCalledWith(
      CALIFORNIA,
      PART_OF,
      SCOPE,
    );
  });

  it("needs the three picks, and two different things", async () => {
    expect((await check(payload(null, "", null, null))).errors).toEqual([
      "Pick the left thing.",
      "Pick the relation.",
      "Pick the right thing.",
    ]);
    expect(
      (await check(payload(CALIFORNIA, "is a part of", CALIFORNIA))).errors,
    ).toEqual(["Pick two different things."]);
  });

  it("refuses something that isn't a relation", async () => {
    expect(
      (await check(payload(POSTAL_AREA, "is a part of", CALIFORNIA, "730044")))
        .errors,
    ).toEqual(["physical object (730044) isn't a relation."]);
  });

  it("refuses the 1146, 1225, 1726 and 1980 families, saying where they are made", async () => {
    const refused = async (relation: Uid) =>
      (await check(payload(POSTAL_AREA, "x", CALIFORNIA, relation))).errors;

    expect(await refused("5277")).toEqual([
      "partial specialization of class makes a kind: use a Define Kind form.",
    ]);
    expect(await refused("5396")).toEqual([
      "by definition being a specified kind of physical object qualifies a kind with a value: use Qualify Aspect or Qualify Information.",
    ]);
    expect(await refused("5020")).toEqual([
      "equality of an aspect to a qualitative aspect classifies an individual: use an individual form (Individual Aspect for a quality).",
    ]);
    expect(await refused("1982")).toEqual([
      "abbreviation for a term for an object gives a thing a name: use Add Name.",
    ]);
  });

  it("needs one of the relation's expressions", async () => {
    expect((await check(payload(POSTAL_AREA, "", CALIFORNIA))).errors).toEqual([
      "Pick how the fact reads.",
    ]);
    expect(
      (await check(payload(POSTAL_AREA, "is near", CALIFORNIA))).errors,
    ).toEqual([`"is near" isn't one of ${NAMES[PART_OF]}'s expressions.`]);
  });

  it("refuses a fact that exists, either way round and whatever its phrase", async () => {
    const exists = [
      "Oakland is a part of California already exists (fact 2000000212).",
    ];
    expect(
      (await check(payload(OAKLAND, "is a part of", CALIFORNIA))).errors,
    ).toEqual(exists);
    expect(
      (await check(payload(CALIFORNIA, "is a whole of", OAKLAND))).errors,
    ).toEqual(exists);

    // Stored the other way round with a forward phrase (the Minecraft lab
    // facts): still the same relation between the same two things.
    const backwards = {
      ...OAKLAND_IN_CALIFORNIA,
      fact_uid: "2000017804",
      lh_object_uid: CALIFORNIA,
      lh_object_name: "California",
      rh_object_uid: POSTAL_AREA,
      rh_object_name: "postal area 94610",
    };
    expect(
      (await check(PART, archivist([...PHRASES, backwards]))).errors,
    ).toEqual([
      "California is a part of postal area 94610 already exists (fact 2000017804).",
    ]);
  });

  it("refuses a pick the caller can't see, without saying which reason", async () => {
    expect(
      (await check(payload(POSTAL_AREA, "is a part of", "999999999"))).errors,
    ).toEqual([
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

    expect((await check(PART, a)).errors).toEqual(["Archivist is down"]);
  });

  it("refuses a model without the payload tag", async () => {
    expect(await check({ lh_object: {} })).toEqual({
      valid: false,
      errors: [
        "A binary fact is written from the Create Binary Fact form's payload (modelType binary-fact)",
      ],
      warnings: [],
    });
  });
});

describe("binary fact routing (#1124)", () => {
  it("is routed by its tag, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(PART)).toBe(
      ModelType.BINARY_FACT,
    );
    expect(new TypeDetector().detectModelType(PART)).toBe(
      ModelType.BINARY_FACT,
    );
    expect(writer().canHandle(ModelType.BINARY_FACT)).toBe(true);
    expect(checkModellingPayload(PART)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({
        modelType: "binary-fact",
        lh_object: { lh_object_uid: POSTAL_AREA },
      }),
    ).toMatchObject({ status: "invalid" });
  });

  it("passes the gateway's structure check without a name", () => {
    expect(
      new ModelValidator(new TypeDetector()).validateModel(PART),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
    expect(
      new ModelValidationService(new ModelTypeDetectorService()).validateModel(
        PART,
      ),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
  });
});
