import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  CREATE_DENIED_MESSAGE,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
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
    controller = new ModelController(modelService as any);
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
    controller = new ModelController(modelService as any);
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

// #1051: POST /model/persist describes the caller for updates as for creates
// (#1102), and Archivist decides on every draft before writing any.
describe("ModelController — POST /model/persist", () => {
  const user = {
    username: "benson",
    visibleCollections: [500, 1049],
    defaultCollectionId: 500,
    ownedCollections: [500],
    isAdmin: false,
  };
  let modelService: { persistDrafts: jest.Mock };
  let controller: ModelController;

  beforeEach(() => {
    modelService = {
      persistDrafts: jest
        .fn()
        .mockResolvedValue({ data: { created: [], updated: [], failed: [] } }),
    };
    controller = new ModelController(modelService as any);
  });

  const existing = (extra: Record<string, unknown> = {}) => ({
    fact_uid: 2000000001,
    lh_object_uid: 1001,
    rel_type_uid: 5935,
    rh_object_uid: 1002,
    full_definition: "edited",
    ...extra,
  });

  it("passes an update on as written: no default collection, no claims", async () => {
    await controller.persistFacts(user as any, {
      drafts: [
        existing({
          collection_name: "Everyone's Facts",
          callerScope: { isAdmin: true },
          deleteScope: { isAdmin: true },
        }),
      ],
    });

    const [[draft], scope] = modelService.persistDrafts.mock.calls[0];
    expect(draft).toEqual(existing());
    expect(scope).toEqual(
      expect.objectContaining({ writableCollections: [500], isAdmin: false }),
    );
  });

  it("still describes a new draft as a create", async () => {
    await controller.persistFacts(user as any, {
      drafts: [{ ...existing(), fact_uid: 1 }],
    });

    const [[draft]] = modelService.persistDrafts.mock.calls[0];
    expect(draft).toMatchObject({ author: "benson", collection_uid: 500 });
  });

  it.each([UPDATE_DENIED_MESSAGE, CREATE_DENIED_MESSAGE])(
    "answers Archivist's refusal (%s) with 403",
    async (message) => {
      modelService.persistDrafts.mockRejectedValue(new Error(message));

      await expect(
        controller.persistFacts(user as any, { drafts: [existing()] }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it("refuses a draft that isn't an object", async () => {
    await expect(
      controller.persistFacts(user as any, { drafts: [null] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(modelService.persistDrafts).not.toHaveBeenCalled();
  });
});
