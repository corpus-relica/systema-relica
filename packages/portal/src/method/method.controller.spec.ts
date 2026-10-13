import { Test, TestingModule } from "@nestjs/testing";
import { ForbiddenException, HttpException } from "@nestjs/common";
import { MethodController } from "./method.controller";
import { MethodService } from "./method.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

// #1045: removing a method definition deletes its facts, so the REST route
// forwards the session's delete scope and answers a denial with 403.
describe("MethodController — DELETE /method/:uid", () => {
  const DENIED = "Delete denied: your privileges do not permit this deletion";
  let controller: MethodController;
  let removeMethodDefinition: jest.Mock;

  const user = {
    visibleCollections: [11, 22],
    defaultCollectionId: 11,
    isAdmin: false,
  } as any;

  beforeEach(async () => {
    removeMethodDefinition = jest
      .fn()
      .mockResolvedValue({ methodEntityUid: 9, removed: true });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MethodController],
      providers: [
        { provide: MethodService, useValue: { removeMethodDefinition } },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();
    controller = module.get(MethodController);
  });

  it("forwards the session scope", async () => {
    await expect(controller.removeMethodDefinition(user, 9)).resolves.toEqual({
      success: true,
      data: { methodEntityUid: 9, removed: true },
    });
    expect(removeMethodDefinition).toHaveBeenCalledWith(9, {
      visibleCollections: [11, 22],
      writableCollections: [11],
      defaultCollectionId: 11,
      isAdmin: false,
    });
  });

  it("answers a denial with 403 and the generic message", async () => {
    removeMethodDefinition.mockRejectedValue(new Error(DENIED));

    const error = await controller
      .removeMethodDefinition(user, 9)
      .catch((e) => e);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.message).toBe(DENIED);
  });

  it("keeps other failures as 422", async () => {
    removeMethodDefinition.mockRejectedValue(
      new Error("Cannot remove system method"),
    );

    const error = await controller
      .removeMethodDefinition(user, 9)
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
    visibleCollections: [11, 22],
    defaultCollectionId: 11,
    isAdmin: true,
  } as any;
  const steps = [{ let: "a", target: 730044, method: "create" }];

  beforeEach(async () => {
    dryRunMethodScript = jest.fn().mockResolvedValue({
      ok: false,
      steps: [],
      failedStep: { index: 0, target: 730044, method: "create", message: "x" },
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
      collectionUid: 11,
      visibleCollections: [1],
    });

    expect(response.success).toBe(true);
    expect(response.data.ok).toBe(false);
    expect(dryRunMethodScript).toHaveBeenCalledWith({
      steps,
      collectionUid: 11,
      visibleCollections: [11, 22],
      defaultCollectionId: 11,
      ownedCollections: [],
      isAdmin: true,
    });
  });

  it("passes the collections the caller owns besides the default (#1288)", async () => {
    await controller.dryRunMethodScript(
      { ...user, ownedCollections: [11, 44] } as any,
      { steps, collectionUid: 44 },
    );
    expect(dryRunMethodScript).toHaveBeenLastCalledWith(
      expect.objectContaining({ collectionUid: 44, ownedCollections: [44] }),
    );
  });

  it("answers a malformed script with 400, naming the field", async () => {
    const error = await controller
      .dryRunMethodScript(user, { steps: [{ target: 1 }] })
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
    visibleCollections: [11, 22],
    defaultCollectionId: 11,
    ownedCollections: [11, 44],
    isAdmin: false,
  } as any;
  const steps = [{ let: "a", target: 730044, method: "create" }];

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
      collectionUid: 44,
      key: "k1",
      visibleCollections: [1],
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
      collectionUid: 44,
      key: "k1",
      visibleCollections: [11, 22],
      defaultCollectionId: 11,
      ownedCollections: [44],
      isAdmin: false,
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

  const user = { visibleCollections: [11, 22] } as any;
  const methods = [
    { name: "getDriver", definedOn: 670122, params: [], inherited: true },
  ];

  beforeEach(async () => {
    // Archivist's method:list answer
    listMethods = jest.fn().mockResolvedValue({ entityUid: 7, methods });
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
    await expect(controller.listMethods(user, 7)).resolves.toEqual({
      success: true,
      data: { entityUid: 7, methods },
    });
    expect(listMethods).toHaveBeenCalledWith(7, [11, 22], false);
  });

  it("asks for a kind's individuals' methods when told", async () => {
    await controller.listMethods(user, 7, "true");
    expect(listMethods).toHaveBeenCalledWith(7, [11, 22], true);
  });

  it("answers a failure with 422", async () => {
    listMethods.mockRejectedValue(new Error("No such entity"));

    const error = await controller.listMethods(user, 7).catch((e) => e);

    expect(error).toBeInstanceOf(HttpException);
    expect(error.getStatus()).toBe(422);
  });
});
