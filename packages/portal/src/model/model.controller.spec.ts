import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { CREATE_DENIED_MESSAGE } from "@relica/websocket-contracts";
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

// #1261: POST /model/submit describes the caller as any fact create does,
// and every outcome from Clarity2 is passed on as data.
describe("ModelController — POST /model/submit", () => {
  const model = {
    modelType: "name",
    meta: { collection: { uid: 1000006985, name: "benson's Facts" } },
  };
  const user = {
    username: "benson",
    visibleCollections: [1000006985, 1049],
    defaultCollectionId: 1000006985,
    ownedCollections: [1000006985],
    isAdmin: false,
  };
  let modelService: { submitModel: jest.Mock };
  let controller: ModelController;

  beforeEach(() => {
    modelService = {
      submitModel: jest
        .fn()
        .mockResolvedValue({ success: false, outcome: "refused" }),
    };
    controller = new ModelController(modelService as any, {} as any);
  });

  it("resolves the scope from the token", () => {
    const interceptors = new Reflector().get(
      INTERCEPTORS_METADATA,
      ModelController.prototype.submitModel,
    );
    expect(interceptors).toContain(CollectionScopeInterceptor);
  });

  it("sends the model with the session's caller and passes the answer on", async () => {
    const result = await controller.submitModel(user as any, {
      model,
      previewKey: "k",
    });

    expect(result).toEqual({ success: false, outcome: "refused" });
    expect(modelService.submitModel).toHaveBeenCalledWith({
      model,
      previewKey: "k",
      visibleCollections: [1000006985, 1049],
      callerScope: {
        visibleCollections: [1000006985, 1049],
        writableCollections: [1000006985],
        defaultCollectionId: 1000006985,
        isAdmin: false,
      },
      author: "benson",
    });
  });

  it.each([
    [
      "no visible collections",
      { ...user, visibleCollections: [] },
      { model },
      ForbiddenException,
    ],
    [
      "no username",
      { ...user, username: undefined },
      { model },
      UnauthorizedException,
    ],
    ["no model", user, {}, BadRequestException],
    [
      "a collection that isn't a UID",
      user,
      { model: { ...model, meta: { collection: { uid: "mine" } } } },
      BadRequestException,
    ],
    [
      "a previewKey that isn't text",
      user,
      { model, previewKey: 5 },
      BadRequestException,
    ],
  ])("refuses %s before Clarity2", async (_, caller, body, error) => {
    await expect(
      controller.submitModel(caller as any, body as any),
    ).rejects.toBeInstanceOf(error);
    expect(modelService.submitModel).not.toHaveBeenCalled();
  });

  it("answers Archivist's denial of the collection with 403", async () => {
    modelService.submitModel.mockRejectedValue(
      new Error(CREATE_DENIED_MESSAGE),
    );
    await expect(
      controller.submitModel(user as any, { model }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
