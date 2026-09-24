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
