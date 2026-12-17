import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ModelTypeDetectorService } from "../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../orchestration/definition/validation/type.detector";
import { ModelType } from "../../../types/fact-generation.types";
import { QualifyInformationWriter } from "../definition/qualify-information.writer";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../validation/model-validation.service";

// #1123: the Qualify Information form's payload becomes the kind's new
// values, each `value > 1726 > information kind` with the library's
// definition split, as Qualify Aspect's (#1122).

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const API_STANDARD = "970035";
const INFORMATION = "970002";
const NAMES: Record<Uid, string> = {
  [API_STANDARD]: "API standard",
  [INFORMATION]: "information",
};

// The form's sample (the #1123 fact spec).
const payload: PayloadOf<"qualify-information"> = {
  modelType: "qualify-information",
  uid: "1",
  information: API_STANDARD,
  values: [{ name: "API 9999", definition: "for the testing of widget pumps" }],
  meta: { collection: COLLECTION },
};

const lookups: Uid[][] = [];
const writer = () =>
  new QualifyInformationWriter(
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
    {} as any,
  );

const options = {
  preview: true,
  allowPartial: true,
  visibleCollections: [COLLECTION.uid],
};

describe("qualify-information writer (#1123)", () => {
  it("writes the sample's one fact, value first, with the definition split", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(facts).toEqual([
      {
        lh_object_uid: "1",
        lh_object_name: "API 9999",
        rel_type_uid: "1726",
        rel_type_name: "is a qualification of",
        rh_object_uid: API_STANDARD,
        rh_object_name: "API standard",
        partial_definition: "for the testing of widget pumps",
        full_definition: "is an API standard for the testing of widget pumps",
        collection_uid: COLLECTION.uid,
        collection_name: COLLECTION.name,
      },
    ]);
  });

  it("gives information itself a value, as the library does", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        information: INFORMATION,
        values: [
          {
            name: "secret information",
            definition: "that only named people may read",
          },
        ],
      },
      options,
    );

    expect(
      facts.map((f) => [
        f.lh_object_name,
        f.rel_type_uid,
        f.rh_object_uid,
        f.full_definition,
      ]),
    ).toEqual([
      [
        "secret information",
        "1726",
        INFORMATION,
        "is an information that only named people may read",
      ],
    ]);
  });

  it("numbers several values from the payload's uid, trims them, and skips empty rows", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        uid: "3",
        values: [
          { name: " API 9998 ", definition: "" },
          { name: "  ", definition: "nothing" },
          { name: "API 9999", definition: "for widget pumps" },
        ],
      },
      options,
    );

    expect(
      facts.map((f) => [f.lh_object_uid, f.lh_object_name, f.full_definition]),
    ).toEqual([
      ["3", "API 9998", ""],
      ["4", "API 9999", "is an API standard for widget pumps"],
    ]);
  });

  it("names the kind from the caller's collections", async () => {
    lookups.length = 0;
    await writer().generateFacts(payload, options);

    expect(lookups).toEqual([[API_STANDARD]]);
  });

  it("refuses an untagged model", async () => {
    await expect(
      writer().generateFacts(
        { information: API_STANDARD, values: [] } as any,
        options,
      ),
    ).rejects.toThrow("Qualify Information form's payload");
    expect(writer().validateModel({ information: API_STANDARD }).valid).toBe(
      false,
    );
  });

  it("refuses Qualify Aspect's payload", () => {
    expect(writer().canHandle(ModelType.QUALIFY_ASPECT)).toBe(false);
    expect(
      writer().validateModel({ ...payload, modelType: "qualify-aspect" }).valid,
    ).toBe(false);
  });

  it("refuses more new values than there are temporary UIDs", async () => {
    await expect(
      writer().generateFacts(
        {
          ...payload,
          uid: "98",
          values: [
            { name: "a", definition: "" },
            { name: "b", definition: "" },
            { name: "c", definition: "" },
          ],
        },
        options,
      ),
    ).rejects.toThrow("At most 2 new values in one submit");
  });

  it("is routed by its tag, and its shape is checked", () => {
    expect(new ModelTypeDetectorService().detectModelType(payload)).toBe(
      ModelType.QUALIFY_INFORMATION,
    );
    expect(new TypeDetector().detectModelType(payload)).toBe(
      ModelType.QUALIFY_INFORMATION,
    );
    expect(writer().canHandle(ModelType.QUALIFY_INFORMATION)).toBe(true);
    expect(checkModellingPayload(payload)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ ...payload, aspect: API_STANDARD }),
    ).toMatchObject({ status: "invalid" });
  });

  it("passes the gateway's structure check without a name of its own", () => {
    // The rows carry the names; the writer's checkModel checks them.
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
    const misspelt: PayloadOf<"qualify-information"> = {
      ...payload,
      // @ts-expect-error the field is `values`
      value: [],
    };
    expect(misspelt).toBeDefined();
  });
});
