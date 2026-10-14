import { HttpException } from "@nestjs/common";
import {
  COLLECTION_REFERENCED_MESSAGE,
  DELETE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { CollectionsController } from "./collections.controller";
import { CollectionCallerRefusal } from "../shared/services/collections.service";

// REST /api/collections (#1288): the session goes to the service; refusals
// answer with their HTTP status.
describe("CollectionsController", () => {
  const user = {
    userId: "36",
    username: "benson",
    email: "",
    jwt: "jwt",
    visibleCollections: [10, 44],
    defaultCollectionId: 10,
    ownedCollections: [10, 44],
  };
  let service: Record<string, jest.Mock>;
  let controller: CollectionsController;

  beforeEach(() => {
    service = {
      create: jest.fn().mockResolvedValue({ uid: 44, name: "Import" }),
      drop: jest.fn().mockResolvedValue({ success: true }),
      empty: jest.fn(),
      references: jest.fn(),
    };
    controller = new CollectionsController(service as any);
  });

  const statusOf = async (call: Promise<unknown>) =>
    ((await call.catch((e) => e)) as HttpException).getStatus();

  it("creates for the session and answers {success, data}", async () => {
    const answer = await controller.create(user, { name: "Import" });
    expect(answer).toEqual({
      success: true,
      data: { uid: 44, name: "Import" },
    });
    expect(service.create).toHaveBeenCalledWith(user, {
      name: "Import",
      description: undefined,
    });
  });

  it("passes the drop confirmation only when it is 'true'", async () => {
    await controller.drop(user, 44, "true");
    await controller.drop(user, 44, "yes");
    expect(service.drop.mock.calls.map(([, , c]) => c)).toEqual([true, false]);
  });

  it("answers a drop that would leave references with 409", async () => {
    service.drop.mockRejectedValue(new Error(COLLECTION_REFERENCED_MESSAGE));
    expect(await statusOf(controller.drop(user, 44))).toBe(409);
  });

  it("passes the empty confirmation only when it is 'true' (#1314)", async () => {
    await controller.empty(user, 44, "true");
    await controller.empty(user, 44);
    expect(service.empty.mock.calls.map(([, , c]) => c)).toEqual([true, false]);
  });

  it("answers an empty that would leave references with 409 (#1314)", async () => {
    service.empty.mockRejectedValue(new Error(COLLECTION_REFERENCED_MESSAGE));
    expect(await statusOf(controller.empty(user, 44))).toBe(409);
  });

  it("answers denials and guests with 403", async () => {
    service.empty.mockRejectedValue(new Error(DELETE_DENIED_MESSAGE));
    expect(await statusOf(controller.empty(user, 44))).toBe(403);
    service.references.mockRejectedValue(new CollectionCallerRefusal("no"));
    expect(await statusOf(controller.references(user, 44))).toBe(403);
  });
});
