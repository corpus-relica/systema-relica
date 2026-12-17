import { describe, it, expect, jest } from "@jest/globals";

import { DefinitionWriteHandlers } from "../definition/write.handlers";

// #1261: submit runs the same checks before the writers as preview does,
// and needs the caller Portal describes.

const SCOPE = {
  visibleCollections: ["1000006985"],
  writableCollections: ["1000006985"],
  isAdmin: false,
};

function handlers(valid = true) {
  const modelValidator = {
    validateModel: jest.fn(async () => ({
      valid,
      errors: valid ? [] : ["Model must have a name, title, or label"],
      warnings: [],
    })),
  };
  const orchestration = {
    submitModel: jest.fn(async () => ({
      success: true,
      outcome: "written",
      preview: { modelType: "name", facts: [] },
      facts: [],
      factIds: ["2000000001"],
    })),
  };
  return {
    orchestration,
    handlers: new DefinitionWriteHandlers(
      modelValidator as any,
      orchestration as any,
    ),
  };
}

// No form payload tag: the shape check passes it, ModelValidator decides.
const model = { nature: "kind", category: "physical-object", name: "e-bike" };
const payload = {
  model,
  visibleCollections: ["1000006985"],
  callerScope: SCOPE,
  author: "benson",
};

describe("Clarity2 submit handler", () => {
  it("hands the model and the caller to the submit", async () => {
    const { handlers: h, orchestration } = handlers();

    const response: any = await h.handleSubmitModel({} as any, {
      id: "m1",
      payload: { ...payload, previewKey: "k" },
    });

    expect(response).toMatchObject({
      success: true,
      data: { outcome: "written", factIds: ["2000000001"] },
    });
    expect(orchestration.submitModel).toHaveBeenCalledWith(model, {
      visibleCollections: ["1000006985"],
      callerScope: SCOPE,
      author: "benson",
      previewKey: "k",
    });
  });

  it("answers ModelValidator's errors as a refusal, writing nothing", async () => {
    const { handlers: h, orchestration } = handlers(false);

    const response: any = await h.handleSubmitModel({} as any, {
      id: "m1",
      payload,
    });

    expect(response).toMatchObject({
      success: true,
      data: {
        outcome: "refused",
        reasons: ["Model must have a name, title, or label"],
      },
    });
    expect(orchestration.submitModel).not.toHaveBeenCalled();
  });

  it.each([
    ["no visible collections", { visibleCollections: [] }],
    ["no caller scope", { callerScope: undefined }],
    ["no author", { author: "" }],
  ])("refuses a request with %s", async (_, change) => {
    const { handlers: h, orchestration } = handlers();

    const response: any = await h.handleSubmitModel({} as any, {
      id: "m1",
      payload: { ...payload, ...change },
    });

    expect(response.success).toBe(false);
    expect(orchestration.submitModel).not.toHaveBeenCalled();
  });
});
