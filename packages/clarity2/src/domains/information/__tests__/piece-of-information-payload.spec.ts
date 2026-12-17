import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ModelTypeDetectorService } from "../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../orchestration/definition/validation/type.detector";
import { ModelType } from "../../../types/fact-generation.types";
import { PieceOfInformationWriter } from "../definition/piece-of-information.writer";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../validation/model-validation.service";

// #1121: the Information form's payload becomes one piece of information,
// a kind of information the Gellish way: `info > 1726 > kind` with the text
// split as the library does, `subject > R > info` (R under 1273, read with
// its first forward phrase) and `carrier > 4996 > info`.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const NOTE = "490217";
const STATEMENT = "491285";
const ROOF = "1000006815";
const MIKE = "1000000087";
const PRINTOUT = "1000006748";
const DESCRIBED_IN = "5046";
const ABOUT = "1273";
const SPECIFICATION = "5870";
const NAMES: Record<Uid, string> = {
  [NOTE]: "note",
  [STATEMENT]: "statement",
  [ROOF]: "the roof",
  [MIKE]: "Theo Hale",
  [PRINTOUT]: "Police Report 26-4411 printout",
  [DESCRIBED_IN]: "inclusion of information about an individual thing",
  [ABOUT]: "information about an individual thing",
  [SPECIFICATION]: "specification of an individual thing",
};
// Each relation's 6066 base phrases, as Archivist answers them.
const PHRASES: Record<Uid, { fact_uid: Uid; phrase: string }[]> = {
  [DESCRIBED_IN]: [{ fact_uid: "1007790", phrase: "is described in" }],
  [ABOUT]: [{ fact_uid: "1004244", phrase: "is described by information" }],
  [SPECIFICATION]: [{ fact_uid: "1027442", phrase: "is specified by" }],
};

const TEXT = "Water comes through over the kitchen when it rains.";

// The form's sample (the #1121 fact spec).
const payload: PayloadOf<"piece-of-information"> = {
  modelType: "piece-of-information",
  uid: "1",
  name: "Kitchen leak note",
  kinds: [NOTE],
  text: TEXT,
  about: [
    { subject: ROOF, relation: DESCRIBED_IN },
    { subject: MIKE, relation: DESCRIBED_IN },
  ],
  carriers: [PRINTOUT],
  meta: { collection: COLLECTION },
};

const lookups: Uid[][] = [];
const phraseLookups: unknown[][] = [];
const archivist = {
  getFactsWithExactRelation: jest.fn(
    async (uid: Uid, rel: Uid, scope: Uid[]) => {
      phraseLookups.push([uid, rel, scope]);
      return (PHRASES[uid] ?? []).map(({ fact_uid, phrase }) => ({
        fact_uid,
        lh_object_name: phrase,
        rel_type_uid: "6066",
        rh_object_uid: uid,
      }));
    },
  ),
};
const writer = () =>
  new PieceOfInformationWriter(
    {} as any,
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) => {
        lookups.push(uids);
        return uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: NAMES[uid] ?? `${uid}` }],
        }));
      }),
    } as any),
    archivist as any,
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

describe("piece-of-information writer (#1121)", () => {
  it("writes the sample's four facts: the qualification, then about, then the carrier", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(facts).toEqual([
      {
        ...base,
        lh_object_uid: "1",
        lh_object_name: "Kitchen leak note",
        rel_type_uid: "1726",
        rel_type_name: "is a qualification of",
        rh_object_uid: NOTE,
        rh_object_name: "note",
        partial_definition: TEXT,
        full_definition: `is a note ${TEXT}`,
      },
      {
        ...base,
        lh_object_uid: ROOF,
        lh_object_name: "the roof",
        rel_type_uid: DESCRIBED_IN,
        rel_type_name: "is described in",
        rh_object_uid: "1",
        rh_object_name: "Kitchen leak note",
      },
      {
        ...base,
        lh_object_uid: MIKE,
        lh_object_name: "Theo Hale",
        rel_type_uid: DESCRIBED_IN,
        rel_type_name: "is described in",
        rh_object_uid: "1",
        rh_object_name: "Kitchen leak note",
      },
      {
        ...base,
        lh_object_uid: PRINTOUT,
        lh_object_name: "Police Report 26-4411 printout",
        rel_type_uid: "4996",
        rel_type_name: "is presenter of",
        rh_object_uid: "1",
        rh_object_name: "Kitchen leak note",
      },
    ]);
  });

  it("qualifies each kind, with the text split for each", async () => {
    const facts = await writer().generateFacts(
      { ...payload, kinds: [NOTE, STATEMENT], about: [], carriers: [] },
      options,
    );

    expect(
      facts.map((f) => [
        f.lh_object_uid,
        f.rel_type_uid,
        f.rh_object_uid,
        f.partial_definition,
        f.full_definition,
      ]),
    ).toEqual([
      ["1", "1726", NOTE, TEXT, `is a note ${TEXT}`],
      ["1", "1726", STATEMENT, TEXT, `is a statement ${TEXT}`],
    ]);
  });

  it("reads each about row with its relation's first forward phrase", async () => {
    phraseLookups.length = 0;
    const facts = await writer().generateFacts(
      {
        ...payload,
        about: [
          { subject: ROOF, relation: ABOUT },
          { subject: MIKE, relation: SPECIFICATION },
        ],
        carriers: [],
      },
      options,
    );

    expect(
      facts
        .slice(1)
        .map((f) => [f.lh_object_uid, f.rel_type_uid, f.rel_type_name]),
    ).toEqual([
      [ROOF, ABOUT, "is described by information"],
      [MIKE, SPECIFICATION, "is specified by"],
    ]);
    // #1248: the readings take both phrase lists.
    expect(phraseLookups).toEqual([
      [ABOUT, "6066", [COLLECTION.uid]],
      [ABOUT, "1986", [COLLECTION.uid]],
      [SPECIFICATION, "6066", [COLLECTION.uid]],
      [SPECIFICATION, "1986", [COLLECTION.uid]],
    ]);
  });

  it("writes only the qualification when there is nothing else, and no text means empty definitions", async () => {
    const facts = await writer().generateFacts(
      { ...payload, text: "  ", about: [], carriers: [] },
      options,
    );

    expect(facts).toHaveLength(1);
    expect(facts[0]).toMatchObject({
      partial_definition: "",
      full_definition: "",
    });
  });

  it("skips rows with an empty pick and trims the name", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        name: "  Kitchen leak note ",
        kinds: [null, NOTE],
        about: [
          { subject: null, relation: DESCRIBED_IN },
          { subject: ROOF, relation: null },
        ],
        carriers: [null],
      },
      options,
    );

    expect(facts.map((f) => [f.lh_object_name, f.rh_object_name])).toEqual([
      ["Kitchen leak note", "note"],
    ]);
  });

  it("names its picks from the caller's collections", async () => {
    lookups.length = 0;
    await writer().generateFacts(payload, options);

    expect(lookups).toEqual([[NOTE, ROOF, DESCRIBED_IN, MIKE, PRINTOUT]]);
  });

  it("refuses an untagged model", async () => {
    await expect(
      writer().generateFacts(
        { name: "field notes", supertypes: ["970002"] } as any,
        options,
      ),
    ).rejects.toThrow("Information form's payload");
    expect(writer().validateModel({ name: "field notes" }).valid).toBe(false);
  });

  it("refuses Qualify Information's payload", () => {
    expect(writer().canHandle(ModelType.QUALIFY_INFORMATION)).toBe(false);
    expect(
      writer().validateModel({ ...payload, modelType: "qualify-information" })
        .valid,
    ).toBe(false);
  });

  it("is routed by its tag, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(payload)).toBe(
      ModelType.PIECE_OF_INFORMATION,
    );
    expect(new TypeDetector().detectModelType(payload)).toBe(
      ModelType.PIECE_OF_INFORMATION,
    );
    expect(writer().canHandle(ModelType.PIECE_OF_INFORMATION)).toBe(true);
    expect(checkModellingPayload(payload)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ ...payload, description: TEXT }),
    ).toMatchObject({ status: "invalid" });
  });

  it("passes the gateway's structure check with no warning", () => {
    expect(
      new ModelValidator(new TypeDetector()).validateModel(payload),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
    expect(
      new ModelValidationService(new ModelTypeDetectorService()).validateModel(
        payload,
      ),
    ).toMatchObject({ valid: true, errors: [], warnings: [] });
  });

  it("no longer detects the old `type: information` model", () => {
    expect(() =>
      new ModelTypeDetectorService().detectModelType({
        type: "information",
        name: "field notes",
      }),
    ).toThrow("Unable to detect model type");
  });
});
