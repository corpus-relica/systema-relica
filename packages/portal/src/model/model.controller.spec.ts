import { ForbiddenException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { INTERCEPTORS_METADATA } from "@nestjs/common/constants";
import { ModelController } from "./model.controller";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";

// #1103: POST /model/preview sends the caller's collections, resolved from the
// token by CollectionScopeInterceptor, so Clarity2 can name referenced entities.
describe("ModelController — POST /model/preview", () => {
  const model = { nature: "kind", name: "sports car", supertypes: [40018] };
  let modelService: { previewModel: jest.Mock };
  let controller: ModelController;

  beforeEach(() => {
    modelService = {
      previewModel: jest.fn().mockResolvedValue({ preview: { facts: [] } }),
    };
    controller = new ModelController(modelService as any, {} as any);
  });

  it("resolves the scope from the token", () => {
    const interceptors = new Reflector().get(
      INTERCEPTORS_METADATA,
      ModelController.prototype.previewModel,
    );
    expect(interceptors).toContain(CollectionScopeInterceptor);
  });

  it("sends the caller's collections, not the model's", async () => {
    const claimed = { ...model, visibleCollections: [1] };

    const result = await controller.previewModel(
      { visibleCollections: [500, 1049] } as any,
      { model: claimed },
    );

    expect(result).toEqual({ facts: [] });
    expect(modelService.previewModel).toHaveBeenCalledWith(
      claimed,
      [500, 1049],
    );
  });

  it("refuses a caller with no visible collections", async () => {
    await expect(
      controller.previewModel({ visibleCollections: [] } as any, { model }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(modelService.previewModel).not.toHaveBeenCalled();
  });
});
