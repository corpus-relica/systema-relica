import { describe, it, expect, jest } from "@jest/globals";
import { checkModellingPayload, type PayloadOf, Uid } from "@relica/types";

import { NameReader } from "../../../orchestration/definition/readers/name.reader";
import { ModelTypeDetectorService } from "../../../validation/model-type-detector.service";
import { TypeDetector } from "../../../orchestration/definition/validation/type.detector";
import { ModelType } from "../../../types/fact-generation.types";
import { QualifyAspectWriter } from "../definition/qualify-aspect.writer";
import { ModelValidator } from "../../../orchestration/definition/validation/model.validator";
import { ModelValidationService } from "../../../validation/model-validation.service";

// #1122: the Qualify Aspect form's payload becomes the aspect's new values,
// each `value > 1726 > aspect` with the library's definition split.

const COLLECTION = { uid: "1000006985", name: "benson's Facts" };
const COLOUR = "550003";

// The form's sample (the #1122 fact spec).
const payload: PayloadOf<"qualify-aspect"> = {
  modelType: "qualify-aspect",
  uid: "1",
  aspect: COLOUR,
  values: [{ name: "teal", definition: "between green and blue" }],
  meta: { collection: COLLECTION },
};

const lookups: Uid[][] = [];
const writer = () =>
  new QualifyAspectWriter(
    {} as any,
    new NameReader({
      getDefinitiveFactsBatch: jest.fn(async (uids: Uid[]) => {
        lookups.push(uids);
        return uids.map((uid) => ({
          uid,
          facts: [{ lh_object_name: uid === COLOUR ? "colour" : `${uid}` }],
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

describe("qualify-aspect writer (#1122)", () => {
  it("writes the sample's one fact, value first, with the definition split", async () => {
    const facts = await writer().generateFacts(payload, options);

    expect(facts).toEqual([
      {
        lh_object_uid: "1",
        lh_object_name: "teal",
        rel_type_uid: "1726",
        rel_type_name: "is a qualification of",
        rh_object_uid: COLOUR,
        rh_object_name: "colour",
        partial_definition: "between green and blue",
        full_definition: "is a colour between green and blue",
        collection_uid: COLLECTION.uid,
        collection_name: COLLECTION.name,
      },
    ]);
  });

  it("numbers several values from the payload's uid, trims them, and skips empty rows", async () => {
    const facts = await writer().generateFacts(
      {
        ...payload,
        uid: "3",
        values: [
          { name: " teal ", definition: "" },
          { name: "  ", definition: "nothing" },
          { name: "ochre", definition: "between yellow and brown" },
        ],
      },
      options,
    );

    expect(
      facts.map((f) => [f.lh_object_uid, f.lh_object_name, f.full_definition]),
    ).toEqual([
      ["3", "teal", ""],
      ["4", "ochre", "is a colour between yellow and brown"],
    ]);
  });

  it("names the aspect from the caller's collections", async () => {
    lookups.length = 0;
    await writer().generateFacts(payload, options);

    expect(lookups).toEqual([[COLOUR]]);
  });

  it("refuses an untagged model", async () => {
    await expect(
      writer().generateFacts({ aspect: COLOUR, values: [] } as any, options),
    ).rejects.toThrow("Qualify Aspect form's payload");
    expect(writer().validateModel({ aspect: COLOUR }).valid).toBe(false);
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
      ModelType.QUALIFY_ASPECT,
    );
    expect(new TypeDetector().detectModelType(payload)).toBe(
      ModelType.QUALIFY_ASPECT,
    );
    expect(writer().canHandle(ModelType.QUALIFY_ASPECT)).toBe(true);
    expect(checkModellingPayload(payload)).toEqual({ status: "valid" });
    expect(
      checkModellingPayload({ ...payload, values: [{ name: "teal" }] }),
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
    const misspelt: PayloadOf<"qualify-aspect"> = {
      ...payload,
      // @ts-expect-error the field is `values`
      value: [],
    };
    expect(misspelt).toBeDefined();
  });
});
