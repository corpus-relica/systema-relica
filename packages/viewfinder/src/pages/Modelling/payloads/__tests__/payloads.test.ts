/* eslint-env jest */
import { checkModellingPayload } from "@relica/types";
import type { ModellingModelType } from "@relica/types";
import { FORM_PAYLOADS } from "..";
import { mapFormToModel } from "../../../../hooks/useClarity2Modelling";
import { modelKey } from "../../../../hooks/modellingPreview";

jest.mock("../../../../socket", () => ({
  portalWs: { sendRequest: jest.fn() },
}));

// #1106: each adopted form sends a payload Clarity2 accepts (the same check
// Clarity2 runs), and every field the form edits is either sent or listed as
// deliberately not sent.

const COLLECTION = { uid: 1000000000, name: "Marc's Facts" };

/** A filled-in form per adopted payload, beyond its initial values. */
const FILLED: { [K in ModellingModelType]: object } = {
  "kind-of-aspect": {
    name: "hue",
    type: "qualitative",
    definitions: ["a colour attribute"],
    supertypes: [1000000123],
    supertypeNames: ["colour"],
    synonyms: ["tint"],
    abbreviations: ["h"],
    codes: ["H"],
    inverses: [],
  },
};

const PROBE = { __probe__: true };

/** Whether `toPayload` reads `field`: changing it changes the payload. */
function reads(
  toPayload: (values: any) => unknown,
  values: Record<string, unknown>,
  field: string
): boolean {
  const before = modelKey(toPayload(values));
  try {
    return modelKey(toPayload({ ...values, [field]: PROBE })) !== before;
  } catch {
    return true; // it touched the field and choked on the probe
  }
}

describe.each(Object.keys(FORM_PAYLOADS) as ModellingModelType[])(
  "%s form payload",
  (modelType) => {
    const { initialValues, toPayload, notSent } = FORM_PAYLOADS[
      modelType
    ] as any;
    const initial = initialValues(COLLECTION);
    const filled = { ...initial, ...FILLED[modelType] };

    it("sends a payload Clarity2 accepts, from the initial values", () => {
      expect(checkModellingPayload(toPayload(initial))).toEqual({
        status: "valid",
      });
    });

    it("sends a payload Clarity2 accepts, from a filled-in form", () => {
      expect(checkModellingPayload(toPayload(filled))).toEqual({
        status: "valid",
      });
    });

    it("is what mapFormToModel sends for this form", () => {
      expect(mapFormToModel(filled, modelType)).toEqual(toPayload(filled));
    });

    it.each(Object.keys(initial))(
      "sends %s, or lists it as not sent",
      (field) => {
        if (field in notSent) {
          expect(reads(toPayload, initial, field)).toBe(false);
        } else {
          expect(reads(toPayload, initial, field)).toBe(true);
        }
      }
    );

    it("lists only fields the form has", () => {
      expect(
        Object.keys(notSent).filter((field) => !(field in initial))
      ).toEqual([]);
    });
  }
);

describe("forms without a shared payload", () => {
  it("keep their untyped mapping", () => {
    expect(
      mapFormToModel({ date: "20260928", collection: COLLECTION }, "date")
    ).toEqual({
      modelType: "date",
      dateValue: "20260928",
      collection: COLLECTION,
    });
  });
});
