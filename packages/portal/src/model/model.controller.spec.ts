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
import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import * as request from "supertest";
import { ModelController } from "./model.controller";
import { ModelService } from "./model.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";
import { CollectionScopeInterceptor } from "../shared/interceptors/collection-scope.interceptor";

// #1103: POST /model/preview sends the caller's collections, resolved from the
// token by CollectionScopeInterceptor, so Clarity2 can name referenced entities.
describe("ModelController — POST /model/preview", () => {
  const model = { nature: "kind", name: "sports car", supertypes: ["40018"] };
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
    const claimed = { ...model, visibleCollections: ["1"] };

    const result = await controller.previewModel(
      { visibleCollections: ["500", "1049"] } as any,
      { model: claimed },
    );

    expect(result).toEqual({ facts: [] });
    expect(modelService.previewModel).toHaveBeenCalledWith(claimed, [
      "500",
      "1049",
    ]);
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
    meta: { collection: { uid: "1000006985", name: "benson's Facts" } },
  };
  const user = {
    username: "benson",
    visibleCollections: ["1000006985", "1049"],
    defaultCollectionId: "1000006985",
    ownedCollections: ["1000006985"],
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
      visibleCollections: ["1000006985", "1049"],
      callerScope: {
        visibleCollections: ["1000006985", "1049"],
        writableCollections: ["1000006985"],
        defaultCollectionId: "1000006985",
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
    visibleCollections: ["500", "1049"],
    defaultCollectionId: "500",
    ownedCollections: ["500"],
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
    fact_uid: "2000000001",
    lh_object_uid: "1001",
    rel_type_uid: "5935",
    rh_object_uid: "1002",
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
      expect.objectContaining({ writableCollections: ["500"], isAdmin: false }),
    );
  });

  it("still describes a new draft as a create", async () => {
    await controller.persistFacts(user as any, {
      drafts: [{ ...existing(), fact_uid: "1" }],
    });

    const [[draft]] = modelService.persistDrafts.mock.calls[0];
    expect(draft).toMatchObject({ author: "benson", collection_uid: "500" });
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

describe("ModelController — POST /model/scaffold (#193)", () => {
  it("scaffold resolves the scope from the token", () => {
    const interceptors = new Reflector().get(
      INTERCEPTORS_METADATA,
      ModelController.prototype.scaffoldFacts,
    );
    expect(interceptors).toContain(CollectionScopeInterceptor);
  });

  it("scaffold sends the session's collections and ignores any in the request", async () => {
    const modelService = {
      scaffoldFacts: jest.fn().mockResolvedValue({ object: {}, facts: [] }),
    };
    const controller = new ModelController(modelService as any);
    const spec = { name: { _field: "lh_object_name" } };
    const payload = { _uid: "1001", name: "car" };
    const options = { placeholderStart: 5 };
    const body = { spec, payload, options, visibleCollections: ["666"] };

    const answer = await controller.scaffoldFacts(
      { visibleCollections: ["500", "1049"] } as any,
      body,
    );

    expect(answer).toEqual({ success: true, object: {}, facts: [] });
    expect(modelService.scaffoldFacts.mock.calls).toEqual([
      [spec, payload, ["500", "1049"], options],
    ]);
  });
});

// #32: the model routes read UIDs as text. Express decodes %23 in a path
// segment, so /model/%2334E-1 asks for the number 3.4.
describe("ModelController over HTTP: UIDs are text (#32)", () => {
  let app: INestApplication;
  const modelService = {
    getModel: jest.fn().mockResolvedValue({ model: { uid: "#34E-1" } }),
    getKindModel: jest.fn().mockResolvedValue({ model: {} }),
    fetchPull: jest.fn().mockResolvedValue({ data: { result: {} } }),
    persistDrafts: jest.fn().mockResolvedValue({ data: {} }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ModelController],
      providers: [
        { provide: ModelService, useValue: modelService },
        {
          provide: CollectionScopeService,
          useValue: {
            resolveForJwt: jest.fn().mockResolvedValue({
              visibleCollections: ["500"],
              defaultCollectionId: "500",
            }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req, _res, next) => {
      req.user = { jwt: "a.b.c", username: "benson" };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it("answers /model/%2334E-1 with the number 3.4's model", async () => {
    const res = await request(app.getHttpServer()).get("/model/%2334E-1");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, model: { uid: "#34E-1" } });
    expect(modelService.getModel).toHaveBeenCalledWith("#34E-1", ["500"]);
  });

  it("reads a digit UID as text", async () => {
    await request(app.getHttpServer()).get("/model/kind/730044");

    expect(modelService.getKindModel).toHaveBeenCalledWith("730044", ["500"]);
  });

  it.each(["/model/0", "/model/007", "/model/car", "/model/%233.4"])(
    "answers 400 for GET %s",
    async (path) => {
      const res = await request(app.getHttpServer()).get(path);

      expect(res.status).toBe(400);
      expect(modelService.getModel).not.toHaveBeenCalled();
    },
  );

  it("pull takes rootUid as text and refuses a JSON number", async () => {
    const ok = await request(app.getHttpServer())
      .post("/model/pull")
      .send({ rootUid: "#34E-1", spec: { _via: "1225" } });
    const refused = await request(app.getHttpServer())
      .post("/model/pull")
      .send({ rootUid: 1000000022, spec: {} });

    expect(ok.status).toBe(201);
    expect(modelService.fetchPull).toHaveBeenCalledWith(
      "#34E-1",
      { _via: "1225" },
      ["500"],
    );
    expect(refused.status).toBe(400);
    expect(refused.body.message).toContain("rootUid must be a UID");
  });

  it("persist refuses a draft whose fact_uid is a JSON number, before writing", async () => {
    const res = await request(app.getHttpServer())
      .post("/model/persist")
      .send({ drafts: [{ fact_uid: 5, lh_object_uid: "1001" }] });

    expect(res.status).toBe(400);
    expect(modelService.persistDrafts).not.toHaveBeenCalled();
  });

  it("persist refuses an existing draft with a number in a UID column (#32)", async () => {
    const res = await request(app.getHttpServer())
      .post("/model/persist")
      .send({ drafts: [{ fact_uid: "2000000001", rh_object_uid: 730044 }] });

    expect(res.status).toBe(400);
    expect(res.body.message).toContain("rh_object_uid must be a UID");
    expect(modelService.persistDrafts).not.toHaveBeenCalled();
  });
});
