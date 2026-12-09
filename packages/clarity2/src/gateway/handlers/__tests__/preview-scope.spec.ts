import { describe, it, expect, jest } from "@jest/globals";

import { DefinitionWriteHandlers } from "../definition/write.handlers";
import { UnresolvedEntityError } from "../../../orchestration/definition/readers/entity-names";

// #1103: a preview carries the caller's collections from Portal. Without them
// it is refused before anything runs; with them, they reach the writers.

function handlers(previewModel: (...args: any[]) => Promise<any>) {
  const modelValidator = {
    validateModel: jest.fn(async () => ({
      valid: true,
      errors: [],
      warnings: [],
    })),
  };
  const orchestration = { previewModel: jest.fn(previewModel) };
  return {
    modelValidator,
    orchestration,
    handlers: new DefinitionWriteHandlers(
      modelValidator as any,
      orchestration as any,
    ),
  };
}

const model = { nature: "kind", name: "sports car", supertypes: ["40018"] };

describe("Clarity2 preview scope", () => {
  it("hands the caller's collections to the preview", async () => {
    const { handlers: h, orchestration } = handlers(async () => ({
      facts: [],
    }));

    const response: any = await h.handlePreviewModel({} as any, {
      id: "m1",
      payload: { model, visibleCollections: ["1000006985", "1049"] },
    });

    expect(response.success).toBe(true);
    expect(orchestration.previewModel).toHaveBeenCalledWith(model, [
      "1000006985",
      "1049",
    ]);
  });

  it.each([
    ["missing", undefined],
    ["empty", []],
    // a UID is text (#31): a number, "0" or a padded UID is refused
    ["numbers", [1049]],
    ["not UIDs", ["0", "007"]],
    ["not an array", "1049"],
  ])(
    "refuses the preview when the scope is %s",
    async (_, visibleCollections) => {
      const {
        handlers: h,
        orchestration,
        modelValidator,
      } = handlers(async () => ({ facts: [] }));

      const response: any = await h.handlePreviewModel({} as any, {
        id: "m2",
        payload: { model, visibleCollections },
      });

      expect(response).toMatchObject({
        success: false,
        error:
          "PREVIEW_MODEL needs the caller's visible collections from Portal",
      });
      expect(modelValidator.validateModel).not.toHaveBeenCalled();
      expect(orchestration.previewModel).not.toHaveBeenCalled();
    },
  );

  it("ignores a scope outside the payload", async () => {
    const { handlers: h, orchestration } = handlers(async () => ({
      facts: [],
    }));

    const response: any = await h.handlePreviewModel({} as any, {
      id: "m3",
      model,
      visibleCollections: ["1049"],
    });

    expect(response.success).toBe(false);
    expect(orchestration.previewModel).not.toHaveBeenCalled();
  });

  it("answers an unresolved reference with the generic message", async () => {
    const { handlers: h } = handlers(async () => {
      throw new UnresolvedEntityError(["1900000001"]);
    });

    const response: any = await h.handlePreviewModel({} as any, {
      id: "m4",
      payload: { model, visibleCollections: ["500"] },
    });

    expect(response).toEqual({
      id: "m4",
      type: "response",
      success: false,
      error:
        "Can't use entity 1900000001: it doesn't exist or isn't visible to you",
    });
  });
});
