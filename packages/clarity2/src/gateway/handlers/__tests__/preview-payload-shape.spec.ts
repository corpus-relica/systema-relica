import { describe, it, expect, jest } from "@jest/globals";
import type { PayloadOf } from "@relica/types";

import { DefinitionWriteHandlers } from "../definition/write.handlers";

// #1106: a model tagged with an adopted form's `modelType` must have that
// form's shared payload shape, or Clarity2 refuses it and names the field.
// A tag without a schema is left alone.

function handlers() {
  const modelValidator = {
    validateModel: jest.fn(async () => ({
      valid: true,
      errors: [],
      warnings: [],
    })),
  };
  const orchestration = {
    previewModel: jest.fn(async () => ({ facts: [] })),
  };
  return {
    modelValidator,
    orchestration,
    handlers: new DefinitionWriteHandlers(
      modelValidator as any,
      orchestration as any,
    ),
  };
}

const kindOfAspect: PayloadOf<"kind-of-aspect"> = {
  modelType: "kind-of-aspect",
  uid: "1",
  name: "hue",
  nature: "kind",
  category: "aspect",
  definitions: ["a colour attribute"],
  supertypes: ["790229"],
  values: [],
  alt_names: { synonyms: [], abbrevs: [], codes: [] },
  meta: { collection: { uid: "1000000000", name: "Marc's Facts" } },
};

const preview = (h: DefinitionWriteHandlers, model: unknown) =>
  h.handlePreviewModel({} as any, {
    id: "m1",
    payload: { model, visibleCollections: ["1000000000"] },
  }) as Promise<any>;

describe("Clarity2 preview payload shape", () => {
  it("previews a Kind of Aspect payload of the right shape", async () => {
    const { handlers: h, orchestration } = handlers();

    const response = await preview(h, kindOfAspect);

    expect(response.success).toBe(true);
    expect(orchestration.previewModel).toHaveBeenCalledWith(kindOfAspect, [
      "1000000000",
    ]);
  });

  it("refuses a misspelt field and names it", async () => {
    const { handlers: h, orchestration, modelValidator } = handlers();
    const { definitions, ...rest } = kindOfAspect;

    const response = await preview(h, { ...rest, definition: definitions });

    expect(response.success).toBe(false);
    expect(response.error).toContain(
      "The model doesn't match the kind-of-aspect payload:",
    );
    expect(response.error).toContain("definitions:");
    expect(response.error).toContain('"definition"');
    expect(modelValidator.validateModel).not.toHaveBeenCalled();
    expect(orchestration.previewModel).not.toHaveBeenCalled();
  });

  it("refuses a field of the wrong type", async () => {
    const { handlers: h, orchestration } = handlers();

    const response = await preview(h, {
      ...kindOfAspect,
      supertypes: [790229], // a number where a UID (text) is wanted
    });

    expect(response.success).toBe(false);
    expect(response.error).toContain("supertypes.0:");
    expect(orchestration.previewModel).not.toHaveBeenCalled();
  });

  it("refuses the collection outside meta", async () => {
    const { handlers: h } = handlers();

    const response = await preview(h, {
      ...kindOfAspect,
      collection: kindOfAspect.meta.collection,
    });

    expect(response.success).toBe(false);
    expect(response.error).toContain('"collection"');
  });

  it.each([
    [
      "a modelType no form has adopted",
      { modelType: "no-such-form", value: 1 },
    ],
    ["no modelType", { nature: "kind", category: "aspect", extra: true }],
  ])("leaves %s alone", async (_, model) => {
    const { handlers: h, orchestration } = handlers();

    const response = await preview(h, model);

    expect(response.success).toBe(true);
    expect(orchestration.previewModel).toHaveBeenCalledWith(model, [
      "1000000000",
    ]);
  });
});
