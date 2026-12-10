import { HttpException, INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import * as request from "supertest";
import {
  COLLECTION_REFERENCED_MESSAGE,
  DELETE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { CollectionsController } from "./collections.controller";
import {
  CollectionCallerRefusal,
  CollectionsService,
} from "../shared/services/collections.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

// REST /api/collections (#1288): the session goes to the service; refusals
// answer with their HTTP status.
describe("CollectionsController", () => {
  const user = {
    userId: "36",
    username: "benson",
    email: "",
    jwt: "jwt",
    visibleCollections: ["10", "44"],
    defaultCollectionId: "10",
    ownedCollections: ["10", "44"],
  };
  let service: Record<string, jest.Mock>;
  let controller: CollectionsController;

  beforeEach(() => {
    service = {
      create: jest.fn().mockResolvedValue({ uid: "44", name: "Import" }),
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
      data: { uid: "44", name: "Import" },
    });
    expect(service.create).toHaveBeenCalledWith(user, {
      name: "Import",
      description: undefined,
    });
  });

  it("answers a drop that would leave references with 409", async () => {
    service.drop.mockRejectedValue(new Error(COLLECTION_REFERENCED_MESSAGE));
    expect(await statusOf(controller.drop(user, "44"))).toBe(409);
  });

  // Nothing can be confirmed past a refusal since #1073.
  it("asks for no confirmation", async () => {
    await controller.drop(user, "44");
    await controller.empty(user, "44");
    expect(service.drop).toHaveBeenCalledWith(user, "44");
    expect(service.empty).toHaveBeenCalledWith(user, "44");
  });

  it('answers a drop that would cut things off from "anything" with 422', async () => {
    service.drop.mockRejectedValue(
      new Error('This would cut "leaf" off from "anything" (730000): …'),
    );
    expect(await statusOf(controller.drop(user, "44"))).toBe(422);
  });

  it("answers an empty that would leave references with 409 (#1314)", async () => {
    service.empty.mockRejectedValue(new Error(COLLECTION_REFERENCED_MESSAGE));
    expect(await statusOf(controller.empty(user, "44"))).toBe(409);
  });

  it("answers denials and guests with 403", async () => {
    service.empty.mockRejectedValue(new Error(DELETE_DENIED_MESSAGE));
    expect(await statusOf(controller.empty(user, "44"))).toBe(403);
    service.references.mockRejectedValue(new CollectionCallerRefusal("no"));
    expect(await statusOf(controller.references(user, "44"))).toBe(403);
  });
});

// #32: the collection routes read the uid as text; Shutter (#29) and
// Archivist (#30) refuse a number.
describe("CollectionsController over HTTP: UIDs are text (#32)", () => {
  let app: INestApplication;
  const service = {
    drop: jest.fn().mockResolvedValue({ success: true }),
    empty: jest.fn().mockResolvedValue({ removed: 0 }),
    references: jest.fn().mockResolvedValue({ refusal: null }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [CollectionsController],
      providers: [
        { provide: CollectionsService, useValue: service },
        {
          provide: CollectionScopeService,
          useValue: {
            resolveForJwt: jest.fn().mockResolvedValue({
              visibleCollections: ["44"],
              defaultCollectionId: "10",
              ownedCollections: ["10", "44"],
            }),
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req, _res, next) => {
      req.user = { userId: "36", username: "benson", jwt: "a.b.c" };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it("drops, empties and checks a collection by its UID as text", async () => {
    await request(app.getHttpServer()).delete("/api/collections/44");
    await request(app.getHttpServer()).post("/api/collections/44/empty");
    await request(app.getHttpServer()).get("/api/collections/44/references");

    expect(service.drop.mock.calls[0][1]).toBe("44");
    expect(service.empty.mock.calls[0][1]).toBe("44");
    expect(service.references.mock.calls[0][1]).toBe("44");
  });

  it.each(["0", "044", "abc"])(
    "answers 400 for /api/collections/%s, dropping nothing",
    async (uid) => {
      const res = await request(app.getHttpServer()).delete(
        `/api/collections/${uid}`,
      );

      expect(res.status).toBe(400);
      expect(service.drop).not.toHaveBeenCalled();
    },
  );
});
