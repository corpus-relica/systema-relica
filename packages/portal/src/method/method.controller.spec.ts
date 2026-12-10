import { Test, TestingModule } from "@nestjs/testing";
import {
  ForbiddenException,
  HttpException,
  INestApplication,
  ValidationPipe,
} from "@nestjs/common";
import * as request from "supertest";
import { MethodController } from "./method.controller";
import { MethodService } from "./method.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

// #1326: method definitions are global, so only an admin may define, update
// or remove one, or preview doing so; anyone else gets 403 before Archivist is
// asked. #1327: each write is previewed first and sent with the preview's key;
// a refused write is data, not an error.
describe("MethodController — checked, admin-only method authoring (#1326, #1327)", () => {
  const ADMIN_REQUIRED = "Admin access required";
  const DENIED = "Delete denied: your privileges do not permit this deletion";
  let controller: MethodController;
  let service: Record<string, jest.Mock>;

  const user = (isAdmin: boolean) =>
    ({
      visibleCollections: ["11", "22"],
      defaultCollectionId: "11",
      isAdmin,
    }) as any;
  const scope = (isAdmin: boolean) => ({
    visibleCollections: ["11", "22"],
    writableCollections: ["11"],
    defaultCollectionId: "11",
    isAdmin,
  });
  const definition = {
    name: "fx_noop",
    kindUid: "730044",
    params: [],
    dsl: "return $self",
  } as any;
  const written = { outcome: "written", op: "define", methodEntityUid: "9" };
  const preview = { op: "define", reasons: [], warnings: [], key: "k" };

  beforeEach(async () => {
    service = {
      previewDefineMethod: jest.fn().mockResolvedValue(preview),
      previewUpdateMethod: jest.fn().mockResolvedValue(preview),
      previewRemoveMethod: jest.fn().mockResolvedValue(preview),
      defineMethod: jest.fn().mockResolvedValue(written),
      updateMethodDefinition: jest.fn().mockResolvedValue(written),
      removeMethodDefinition: jest.fn().mockResolvedValue(written),
    };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MethodController],
      providers: [
        { provide: MethodService, useValue: service },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();
    controller = module.get(MethodController);
  });

  const allCalls = (who: any) => [
    controller.previewDefineMethod(who, definition),
    controller.defineMethod(who, { ...definition, key: "k" }),
    controller.previewUpdateMethod(who, "9", { dsl: "x" } as any),
    controller.updateMethodDefinition(who, "9", { dsl: "x", key: "k" } as any),
    controller.previewRemoveMethod(who, "9"),
    controller.removeMethodDefinition(who, "9", "k"),
  ];

  it.each([
    ["a non-admin", user(false)],
    ["a request with no user", undefined],
  ])("refuses %s on every preview and write with 403", async (_, who) => {
    const errors = await Promise.all(
      allCalls(who).map((call) => call.catch((e) => e)),
    );
    for (const error of errors) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect(error.message).toBe(ADMIN_REQUIRED);
    }
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
  });

  it("previews and writes for an admin, with the session's description and the key", async () => {
    for (const call of allCalls(user(true))) await call;
    const fields = {
      ...definition,
      returns: undefined,
      description: undefined,
      isStatic: undefined,
    };
    const update = {
      dsl: "x",
      params: undefined,
      returns: undefined,
      description: undefined,
    };
    expect(service.previewDefineMethod).toHaveBeenCalledWith(
      fields,
      scope(true),
    );
    expect(service.defineMethod).toHaveBeenCalledWith(fields, scope(true), "k");
    expect(service.previewUpdateMethod).toHaveBeenCalledWith(
      "9",
      update,
      scope(true),
    );
    expect(service.updateMethodDefinition).toHaveBeenCalledWith(
      "9",
      update,
      scope(true),
      "k",
    );
    expect(service.previewRemoveMethod).toHaveBeenCalledWith("9", scope(true));
    expect(service.removeMethodDefinition).toHaveBeenCalledWith(
      "9",
      scope(true),
      "k",
    );
  });

  it("answers a preview and a write as data", async () => {
    await expect(
      controller.previewDefineMethod(user(true), definition),
    ).resolves.toEqual({ success: true, data: preview });
    const refused = {
      outcome: "refused",
      reason: "changed",
      message: "m",
      reasons: [],
    };
    service.defineMethod.mockResolvedValue(refused);
    await expect(
      controller.defineMethod(user(true), { ...definition, key: "old" }),
    ).resolves.toEqual({ success: true, data: refused });
  });

  it("refuses a remove without a key with 400, asking Archivist nothing", async () => {
    const error = await controller
      .removeMethodDefinition(user(true), "9", undefined)
      .catch((e) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(400);
    expect(service.removeMethodDefinition).not.toHaveBeenCalled();
  });

  it("answers Archivist's own refusals (admin, delete rules) with 403, not 422", async () => {
    service.defineMethod.mockRejectedValue(new Error(ADMIN_REQUIRED));
    service.previewUpdateMethod.mockRejectedValue(new Error(ADMIN_REQUIRED));
    service.removeMethodDefinition.mockRejectedValue(new Error(DENIED));

    for (const error of [
      await controller
        .defineMethod(user(true), { ...definition, key: "k" })
        .catch((e) => e),
      await controller
        .previewUpdateMethod(user(true), "9", { dsl: "x" } as any)
        .catch((e) => e),
      await controller
        .removeMethodDefinition(user(true), "9", "k")
        .catch((e) => e),
    ]) {
      expect(error).toBeInstanceOf(ForbiddenException);
    }
  });

  it("keeps other failures (Archivist unreachable, no such method) as 422", async () => {
    service.updateMethodDefinition.mockRejectedValue(
      new Error("Method entity 9 not found"),
    );
    const error = await controller
      .updateMethodDefinition(user(true), "9", { dsl: "x", key: "k" } as any)
      .catch((e) => e);
    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(422);
  });
});

// #1264: POST /method/dry-run-script forwards the script with the session's
// scope. A failed step is data (a success status); a malformed script is 400, a denial
// 403, a script refused before running 422.
describe("MethodController — POST /method/dry-run-script", () => {
  const DENIED =
    "Write denied: your privileges do not permit adding facts to this collection";
  let controller: MethodController;
  let dryRunMethodScript: jest.Mock;

  const user = {
    visibleCollections: ["11", "22"],
    defaultCollectionId: "11",
    isAdmin: true,
    username: "hugo",
    personUid: "1000000081",
  } as any;
  const steps = [{ let: "a", target: "730044", method: "create" }];

  beforeEach(async () => {
    dryRunMethodScript = jest.fn().mockResolvedValue({
      ok: false,
      steps: [],
      failedStep: {
        index: "0",
        target: "730044",
        method: "create",
        message: "x",
      },
      wouldCreate: [],
      wouldDelete: [],
    });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MethodController],
      providers: [
        { provide: MethodService, useValue: { dryRunMethodScript } },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();
    controller = module.get(MethodController);
  });

  it("forwards the session scope and answers a failed step with 200", async () => {
    const response = await controller.dryRunMethodScript(user, {
      steps,
      collectionUid: "11",
      visibleCollections: ["1"],
    });

    expect(response.success).toBe(true);
    expect(response.data.ok).toBe(false);
    expect(dryRunMethodScript).toHaveBeenCalledWith({
      steps,
      collectionUid: "11",
      visibleCollections: ["11", "22"],
      defaultCollectionId: "11",
      ownedCollections: [],
      isAdmin: true,
      author: "hugo",
      authorUid: "1000000081",
    });
  });

  it("passes the collections the caller owns besides the default (#1288)", async () => {
    await controller.dryRunMethodScript(
      { ...user, ownedCollections: ["11", "44"] } as any,
      { steps, collectionUid: "44" },
    );
    expect(dryRunMethodScript).toHaveBeenLastCalledWith(
      expect.objectContaining({
        collectionUid: "44",
        ownedCollections: ["44"],
      }),
    );
  });

  it("answers a malformed script with 400, naming the field", async () => {
    const error = await controller
      .dryRunMethodScript(user, { steps: [{ target: "1" }] })
      .catch((e) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(400);
    expect(JSON.stringify(error.getResponse())).toContain("steps.0.method");
    expect(dryRunMethodScript).not.toHaveBeenCalled();
  });

  it("answers a denial with 403 and a refused script with 422", async () => {
    dryRunMethodScript.mockRejectedValueOnce(new Error(DENIED));
    const denied = await controller
      .dryRunMethodScript(user, { steps })
      .catch((e) => e);
    expect(denied).toBeInstanceOf(ForbiddenException);
    expect(denied.message).toBe(DENIED);

    dryRunMethodScript.mockRejectedValueOnce(
      new Error(
        'Step 1 (create) refers to $b, but no earlier step is named "b"',
      ),
    );
    const refused = await controller
      .dryRunMethodScript(user, { steps })
      .catch((e) => e);
    expect(refused.getStatus()).toBe(422);
  });
});

// #1276: POST /method/commit-script forwards the script and its key with the
// session's scope. Every outcome is data (201); a malformed script or a
// missing key is 400, a denial 403.
describe("MethodController — POST /method/commit-script", () => {
  const DENIED =
    "Write denied: your privileges do not permit adding facts to this collection";
  let controller: MethodController;
  let commitMethodScript: jest.Mock;

  const user = {
    visibleCollections: ["11", "22"],
    defaultCollectionId: "11",
    ownedCollections: ["11", "44"],
    isAdmin: false,
    username: "benson",
    personUid: null,
  } as any;
  const steps = [{ let: "a", target: "730044", method: "create" }];

  beforeEach(async () => {
    commitMethodScript = jest.fn().mockResolvedValue({
      outcome: "refused",
      reason: "changed",
      message: "dry-run it again",
    });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MethodController],
      providers: [
        { provide: MethodService, useValue: { commitMethodScript } },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();
    controller = module.get(MethodController);
  });

  it("forwards the key with the session scope and answers a refusal as data", async () => {
    const response = await controller.commitMethodScript(user, {
      steps,
      collectionUid: "44",
      key: "k1",
      visibleCollections: ["1"],
      isAdmin: true,
    });

    expect(response).toEqual({
      success: true,
      data: {
        outcome: "refused",
        reason: "changed",
        message: "dry-run it again",
      },
    });
    expect(commitMethodScript).toHaveBeenCalledWith({
      steps,
      collectionUid: "44",
      key: "k1",
      visibleCollections: ["11", "22"],
      defaultCollectionId: "11",
      ownedCollections: ["44"],
      isAdmin: false,
      author: "benson",
      authorUid: null,
    });
  });

  it("answers a script without its dry run's key with 400", async () => {
    const error = await controller
      .commitMethodScript(user, { steps })
      .catch((e) => e);

    expect(error.getStatus()).toBe(400);
    expect(JSON.stringify(error.getResponse())).toContain("key");
    expect(commitMethodScript).not.toHaveBeenCalled();
  });

  it("answers a denial with 403", async () => {
    commitMethodScript.mockRejectedValueOnce(new Error(DENIED));
    const denied = await controller
      .commitMethodScript(user, { steps, key: "k1" })
      .catch((e) => e);
    expect(denied).toBeInstanceOf(ForbiddenException);
  });
});

// #1300: GET /method/list/:uid answers the list once, at data.methods.
describe("MethodController — GET /method/list/:uid", () => {
  let controller: MethodController;
  let listMethods: jest.Mock;

  const user = { visibleCollections: ["11", "22"] } as any;
  const methods = [
    { name: "getDriver", definedOn: "670122", params: [], inherited: true },
  ];

  beforeEach(async () => {
    // Archivist's method:list answer
    listMethods = jest.fn().mockResolvedValue({ entityUid: "7", methods });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MethodController],
      providers: [
        { provide: MethodService, useValue: { listMethods } },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();
    controller = module.get(MethodController);
  });

  it("answers the methods as a list at data.methods", async () => {
    await expect(controller.listMethods(user, "7")).resolves.toEqual({
      success: true,
      data: { entityUid: "7", methods },
    });
    expect(listMethods).toHaveBeenCalledWith("7", ["11", "22"], false);
  });

  it("asks for a kind's individuals' methods when told", async () => {
    await controller.listMethods(user, "7", "true");
    expect(listMethods).toHaveBeenCalledWith("7", ["11", "22"], true);
  });

  it("answers a failure with 422", async () => {
    listMethods.mockRejectedValue(new Error("No such entity"));

    const error = await controller.listMethods(user, "7").catch((e) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(422);
  });
});

// #32: method routes read UIDs as text. The path goes through UidPipe; the
// invoke body through @IsUid and the global ValidationPipe (main.ts).
describe("MethodController over HTTP: UIDs are text (#32)", () => {
  let app: INestApplication;
  const methodService = {
    listMethods: jest.fn().mockResolvedValue({ methods: [] }),
    invokeMethod: jest.fn().mockResolvedValue({ returnMap: {} }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [MethodController],
      providers: [
        { provide: MethodService, useValue: methodService },
        {
          provide: CollectionScopeService,
          useValue: {
            resolveForJwt: jest.fn().mockResolvedValue({
              visibleCollections: ["500"],
              defaultCollectionId: "500",
              ownedCollections: ["500"],
              personUid: null,
            }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe());
    app.use((req, _res, next) => {
      req.user = { userId: "7", username: "benson", jwt: "a.b.c" };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it("lists a # number's methods by its UID as written", async () => {
    const res = await request(app.getHttpServer()).get("/method/list/%2334E-1");

    expect(res.status).toBe(200);
    expect(methodService.listMethods).toHaveBeenCalledWith(
      "#34E-1",
      ["500"],
      false,
    );
  });

  it("answers 400 for a list path that isn't a UID", async () => {
    const res = await request(app.getHttpServer()).get("/method/list/1e9");

    expect(res.status).toBe(400);
    expect(methodService.listMethods).not.toHaveBeenCalled();
  });

  it("invokes with text UIDs as sent", async () => {
    const res = await request(app.getHttpServer()).post("/method/invoke").send({
      entityUid: "#34E-1",
      methodName: "getEntity",
      collectionUid: "500",
    });

    expect(res.status).toBe(201);
    expect(methodService.invokeMethod.mock.calls[0][0]).toBe("#34E-1");
    expect(methodService.invokeMethod.mock.calls[0][5]).toBe("500");
  });

  it.each([
    ["a numeric entityUid", { entityUid: 730044, methodName: "create" }],
    [
      "a numeric collectionUid",
      { entityUid: "730044", methodName: "create", collectionUid: 500 },
    ],
  ])("answers 400 for %s, invoking nothing", async (_label, body) => {
    const res = await request(app.getHttpServer())
      .post("/method/invoke")
      .send(body);

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body.message)).toContain("must be a UID");
    expect(methodService.invokeMethod).not.toHaveBeenCalled();
  });
});
