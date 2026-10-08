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
