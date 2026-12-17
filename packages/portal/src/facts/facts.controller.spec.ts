import { Test, TestingModule } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import * as request from "supertest";
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { UPDATE_DENIED_MESSAGE } from "@relica/websocket-contracts";
import { FactsController } from "./facts.controller";
import { FactsService } from "./facts.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

describe("FactsController — PATCH /fact/:uid (metadata update)", () => {
  let controller: FactsController;
  let archivistClient: { getFact: jest.Mock; updateFact: jest.Mock };

  const user = {
    id: 1,
    email: "test@example.com",
    visibleCollections: ["1000000000", "500001"],
    defaultCollectionId: "1000000000",
  } as any;

  const existingFact = {
    fact_uid: "2000003289",
    lh_object_uid: "1000004357",
    rel_type_uid: "1225",
    rh_object_uid: "1000004334",
    collection_uid: "1000000000",
    full_definition: null,
    partial_definition: null,
    remarks: null,
  };

  beforeEach(async () => {
    archivistClient = {
      getFact: jest.fn().mockResolvedValue(existingFact),
      updateFact: jest.fn().mockImplementation(async (payload) => ({
        success: true,
        updatedFact: { ...existingFact, ...payload },
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FactsController],
      providers: [
        { provide: FactsService, useValue: {} },
        { provide: ArchivistSocketClient, useValue: archivistClient },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();

    controller = module.get(FactsController);
  });

  it("updates metadata and sends ONLY fact_uid + provided fields to updateFact", async () => {
    const result = await controller.updateFactMetadata(user, "2000003289", {
      full_definition: "Lake Merritt is a tidal lagoon in Oakland.",
      partial_definition: "a tidal lagoon",
    });

    expect(archivistClient.getFact).toHaveBeenCalledWith(
      "2000003289",
      user.visibleCollections,
    );
    // Merge safety: no collection_uid, no triple fields in the payload.
    expect(archivistClient.updateFact).toHaveBeenCalledWith(
      {
        fact_uid: "2000003289",
        full_definition: "Lake Merritt is a tidal lagoon in Oakland.",
        partial_definition: "a tidal lagoon",
      },
      // The session's caller description, for Archivist to decide (#1051).
      expect.objectContaining({
        visibleCollections: user.visibleCollections,
        writableCollections: ["1000000000"],
        isAdmin: false,
      }),
    );
    expect(result.success).toBe(true);
    expect(result.fact.full_definition).toBe(
      "Lake Merritt is a tidal lagoon in Oakland.",
    );
  });

  it("accepts remarks alone", async () => {
    await controller.updateFactMetadata(user, "2000003289", {
      remarks: "retrofit note",
    });
    expect(archivistClient.updateFact).toHaveBeenCalledWith(
      { fact_uid: "2000003289", remarks: "retrofit note" },
      expect.any(Object),
    );
  });

  it("400s when no updatable field is provided", async () => {
    await expect(
      controller.updateFactMetadata(user, "2000003289", {} as any),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(archivistClient.getFact).not.toHaveBeenCalled();
    expect(archivistClient.updateFact).not.toHaveBeenCalled();
  });

  it("404s when the fact is not visible (unseen collection reads as nonexistent)", async () => {
    archivistClient.getFact.mockResolvedValue(null);

    await expect(
      controller.updateFactMetadata(user, "999", { remarks: "x" }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(archivistClient.updateFact).not.toHaveBeenCalled();
  });

  it("404s when the socket client resolves the truthy miss-envelope instead of null", async () => {
    // BaseWebSocketClient resolves `response?.data || response` — a miss
    // (data: null) therefore yields the WRAPPER object, not null. The
    // controller must key on fact_uid, or it would send an update for a
    // fact the caller can't see.
    archivistClient.getFact.mockResolvedValue({
      id: "abc",
      type: "response",
      success: true,
      data: null,
    });

    await expect(
      controller.updateFactMetadata(user, "999", { remarks: "x" }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(archivistClient.updateFact).not.toHaveBeenCalled();
  });

  it("403s when Archivist refuses the change (#1051)", async () => {
    // Archivist decides on the stored collection: here a global fact or one
    // in a collection the caller only reads.
    archivistClient.updateFact.mockRejectedValue(
      new Error(UPDATE_DENIED_MESSAGE),
    );

    await expect(
      controller.updateFactMetadata(user, "2000003289", { remarks: "x" }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("sends an admin's scope, for Archivist to allow a global fact (#1051)", async () => {
    archivistClient.getFact.mockResolvedValue({
      ...existingFact,
      collection_uid: null,
    });

    const result = await controller.updateFactMetadata(
      { ...user, isAdmin: true },
      "2000003289",
      { remarks: "global fact note" },
    );

    expect(result.success).toBe(true);
    const [, scope] = archivistClient.updateFact.mock.calls[0];
    expect(scope.isAdmin).toBe(true);
  });

  it("describes a session with no collections as able to write nowhere", async () => {
    await controller.updateFactMetadata({} as any, "2000003289", {
      remarks: "x",
    });

    const [, scope] = archivistClient.updateFact.mock.calls[0];
    expect(scope).toEqual(
      expect.objectContaining({
        visibleCollections: [],
        writableCollections: [],
        isAdmin: false,
      }),
    );
  });

  it("does NOT stamp the user's default collection onto the update payload", async () => {
    await controller.updateFactMetadata(user, "2000003289", { remarks: "x" });

    const payload = archivistClient.updateFact.mock.calls[0][0];
    expect(payload).not.toHaveProperty("collection_uid");
    expect(payload).not.toHaveProperty("collection_name");
  });
});

describe("FactsController — GET /fact/relation-instances (#948)", () => {
  let controller: FactsController;
  let factsService: { getFactInstancesOfRelation: jest.Mock };

  const user = {
    id: 1,
    email: "test@example.com",
    visibleCollections: ["1000000000", "500001"],
    defaultCollectionId: "1000000000",
  } as any;

  beforeEach(async () => {
    factsService = {
      getFactInstancesOfRelation: jest
        .fn()
        .mockResolvedValue({ facts: [{ fact_uid: "1" }], totalCount: "1" }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FactsController],
      providers: [
        { provide: FactsService, useValue: factsService },
        { provide: ArchivistSocketClient, useValue: {} },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();

    controller = module.get(FactsController);
  });

  it("coerces params, defaults includeCone=true/page=1/pageSize=25", async () => {
    const result = await controller.getRelationInstances(user, "1190");

    expect(factsService.getFactInstancesOfRelation).toHaveBeenCalledWith(
      "1190",
      user.visibleCollections,
      { includeCone: true, page: 1, pageSize: 25 },
    );
    expect(result).toEqual({
      success: true,
      facts: [{ fact_uid: "1" }],
      totalCount: "1",
    });
  });

  it("passes includeCone=false and pagination through", async () => {
    await controller.getRelationInstances(user, "1190", "false", "3", "50");

    expect(factsService.getFactInstancesOfRelation).toHaveBeenCalledWith(
      "1190",
      user.visibleCollections,
      { includeCone: false, page: 3, pageSize: 50 },
    );
  });

  it("400s on invalid page/pageSize", async () => {
    await expect(
      controller.getRelationInstances(user, "1190", undefined, "0"),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      controller.getRelationInstances(user, "1190", undefined, "1", "101"),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("threads an empty visibleCollections array (default-deny happens downstream)", async () => {
    const scopelessUser = { ...user, visibleCollections: undefined } as any;
    await controller.getRelationInstances(scopelessUser, "1190");

    expect(factsService.getFactInstancesOfRelation).toHaveBeenCalledWith(
      "1190",
      [],
      expect.any(Object),
    );
  });
});

describe("FactsController — GET /fact/required-roles (#949)", () => {
  let controller: FactsController;
  let factsService: { getRequiredRoles: jest.Mock };

  const role1 = { uid: "4733", name: "occurrence", definedOn: "4767" };
  const role2 = { uid: "5645", name: "participant", definedOn: "5644" };

  beforeEach(async () => {
    factsService = {
      getRequiredRoles: jest.fn().mockResolvedValue({ role1, role2 }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FactsController],
      providers: [
        { provide: FactsService, useValue: factsService },
        { provide: ArchivistSocketClient, useValue: {} },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();

    controller = module.get(FactsController);
  });

  it("coerces uid and passes through the #841 role shape", async () => {
    const result = await controller.getRequiredRoles("5644");

    expect(factsService.getRequiredRoles).toHaveBeenCalledWith("5644");
    expect(result).toEqual({ success: true, role1, role2 });
  });

  it("nulls missing halves instead of dropping the keys", async () => {
    factsService.getRequiredRoles.mockResolvedValue({ role1, role2: null });

    const result = await controller.getRequiredRoles("5644");

    expect(result).toEqual({ success: true, role1, role2: null });
  });

  it("returns success:false envelope on service failure", async () => {
    factsService.getRequiredRoles.mockRejectedValue(new Error("socket down"));

    const result = await controller.getRequiredRoles("5644");

    expect(result).toEqual({ success: false, error: "socket down" });
  });
});

// #1045: unrelate deletes a fact, so it forwards the session's delete scope.
describe("FactsController — POST /fact/unrelate", () => {
  const DENIED = "Delete denied: your privileges do not permit this deletion";
  let controller: FactsController;
  let unrelateByTriple: jest.Mock;

  const user = {
    email: "test@example.com",
    visibleCollections: ["1000000000", "500001"],
    defaultCollectionId: "1000000000",
    isAdmin: false,
  } as any;
  const triple = {
    lh_object_uid: "1",
    rel_type_uid: "5935",
    rh_object_uid: "2",
  };

  beforeEach(async () => {
    unrelateByTriple = jest
      .fn()
      .mockResolvedValue({ success: true, fact_uid: "7", message: "ok" });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FactsController],
      providers: [
        { provide: FactsService, useValue: {} },
        { provide: ArchivistSocketClient, useValue: { unrelateByTriple } },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();
    controller = module.get(FactsController);
  });

  it("forwards the session scope: own collection writable", async () => {
    await controller.unrelateFacts(user, triple);

    expect(unrelateByTriple).toHaveBeenCalledWith("1", "5935", "2", {
      visibleCollections: ["1000000000", "500001"],
      writableCollections: ["1000000000"],
      defaultCollectionId: "1000000000",
      isAdmin: false,
    });
  });

  it("passes a not-found result through unchanged", async () => {
    const notFound = { success: false, message: "No fact found with triple" };
    unrelateByTriple.mockResolvedValue(notFound);

    await expect(controller.unrelateFacts(user, triple)).resolves.toEqual(
      notFound,
    );
  });

  it("turns a denial into ForbiddenException with the generic message", async () => {
    unrelateByTriple.mockRejectedValue(new Error(DENIED));

    const error = await controller.unrelateFacts(user, triple).catch((e) => e);

    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.message).toBe(DENIED);
  });
});

describe("FactsController — DELETE /fact/:uid (#810)", () => {
  const DENIED = "Delete denied: your privileges do not permit this deletion";
  let controller: FactsController;
  let deleteFact: jest.Mock;

  const user = {
    email: "test@example.com",
    visibleCollections: ["1000000000", "500001"],
    defaultCollectionId: "1000000000",
    isAdmin: false,
  } as any;

  beforeEach(async () => {
    deleteFact = jest.fn().mockResolvedValue({
      fact_uid: "2000000277",
      success: { result: "success", uid: "2000000277" },
    });
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FactsController],
      providers: [
        { provide: FactsService, useValue: {} },
        { provide: ArchivistSocketClient, useValue: { deleteFact } },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();
    controller = module.get(FactsController);
  });

  it("deletes the fact named, with the session scope", async () => {
    await expect(controller.deleteFact(user, "2000000277")).resolves.toEqual({
      success: true,
      fact_uid: "2000000277",
    });
    expect(deleteFact).toHaveBeenCalledWith("2000000277", {
      visibleCollections: ["1000000000", "500001"],
      writableCollections: ["1000000000"],
      defaultCollectionId: "1000000000",
      isAdmin: false,
    });
  });

  it("answers 404 for a fact that is missing or unseen", async () => {
    deleteFact.mockResolvedValue({ fact_uid: "2000000277", success: false });

    await expect(
      controller.deleteFact(user, "2000000277"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("turns a denial into ForbiddenException", async () => {
    deleteFact.mockRejectedValue(new Error(DENIED));

    await expect(
      controller.deleteFact(user, "2000000277"),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("answers a refusal as data, with Archivist's reason", async () => {
    const reason =
      '"gizmo" would be left without a supertype or classification. Add its new one first, or delete the whole thing.';
    deleteFact.mockRejectedValue(new Error(reason));

    await expect(controller.deleteFact(user, "2000000277")).resolves.toEqual({
      success: false,
      error: reason,
    });
  });
});

describe("FactsController — creates describe the caller (#1102)", () => {
  let controller: FactsController;
  let archivistClient: {
    submitFactBatch: jest.Mock;
    relateByTriple: jest.Mock;
  };

  const user = {
    userId: "7",
    username: "hugo",
    email: "hugo@example.com",
    visibleCollections: ["500", "600"],
    defaultCollectionId: "500",
    isAdmin: false,
  } as any;
  const callerScope = {
    visibleCollections: ["500", "600"],
    writableCollections: ["500"],
    defaultCollectionId: "500",
    isAdmin: false,
  };

  beforeEach(async () => {
    archivistClient = {
      submitFactBatch: jest.fn().mockResolvedValue({ facts: [] }),
      relateByTriple: jest.fn().mockResolvedValue({ fact: { fact_uid: "1" } }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [FactsController],
      providers: [
        { provide: FactsService, useValue: {} },
        { provide: ArchivistSocketClient, useValue: archivistClient },
        { provide: CollectionScopeService, useValue: {} },
      ],
    }).compile();

    controller = module.get(FactsController);
  });

  it("submit-batch stamps the username, not the email, and sends the caller's scope", async () => {
    await controller.submitBatch(user, {
      facts: [{ lh_object_uid: "1", rel_type_uid: "1146", rh_object_uid: "2" }],
    });

    expect(archivistClient.submitFactBatch).toHaveBeenCalledWith({
      facts: [
        expect.objectContaining({ author: "hugo", collection_uid: "500" }),
      ],
      callerScope,
    });
  });

  it("submit-batch refuses a fact whose lh_object_uid is a JSON number, before writing (#32)", async () => {
    // A number 1 isn't a temp to Archivist: it was stored as the thing itself
    await expect(
      controller.submitBatch(user, {
        facts: [
          { lh_object_uid: 1, rel_type_uid: "1225", rh_object_uid: "990010" },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(archivistClient.submitFactBatch).not.toHaveBeenCalled();
  });

  it("submit-batch answers Archivist's denial with 403", async () => {
    archivistClient.submitFactBatch.mockRejectedValueOnce(
      new Error(
        "Write denied: your privileges do not permit adding facts to this collection",
      ),
    );

    await expect(
      controller.submitBatch(user, {
        facts: [
          { lh_object_uid: "1", rel_type_uid: "1146", rh_object_uid: "2" },
        ],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it("relate stamps the username and sends the caller's scope", async () => {
    await controller.relateFacts(user, {
      lh_object_uid: "1",
      rel_type_uid: "5935",
      rh_object_uid: "2",
    });

    expect(archivistClient.relateByTriple).toHaveBeenCalledWith(
      "1",
      "5935",
      "2",
      {
        author: "hugo",
        collection_uid: "500",
        callerScope,
      },
    );
  });

  it("refuses a caller without a username", async () => {
    await expect(
      controller.submitBatch(
        { ...user, username: undefined },
        { facts: [{ lh_object_uid: "1" }] },
      ),
    ).rejects.toThrow("sign in again");
    expect(archivistClient.submitFactBatch).not.toHaveBeenCalled();
  });
});

/**
 * #32: UIDs are text on every route. UidPipe reads them before the handler
 * runs, so a UID that isn't text answers a real 400 (it used to be a 200
 * with success: false), and a # number reaches Archivist as written.
 */
describe("FactsController over HTTP: UIDs are text (#32)", () => {
  let app: INestApplication;
  const factsService = {
    getQualifications: jest.fn().mockResolvedValue([]),
    getSubtypes: jest.fn().mockResolvedValue([]),
    getFactsRelatingEntities: jest.fn().mockResolvedValue([]),
  };
  const archivistClient = {
    deleteFact: jest.fn().mockResolvedValue({ success: true }),
    relateByTriple: jest.fn().mockResolvedValue({ fact: {} }),
    unrelateByTriple: jest.fn().mockResolvedValue({ success: true }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [FactsController],
      providers: [
        { provide: FactsService, useValue: factsService },
        { provide: ArchivistSocketClient, useValue: archivistClient },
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
    app.use((req, _res, next) => {
      req.user = { userId: "7", username: "hugo", jwt: "a.b.c" };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => jest.clearAllMocks());

  it("passes a # number in the path through as written", async () => {
    const res = await request(app.getHttpServer()).get(
      "/fact/qualifications/%2334E-1",
    );

    expect(res.status).toBe(200);
    expect(factsService.getQualifications).toHaveBeenCalledWith("#34E-1", [
      "500",
    ]);
  });

  it("passes a digit UID in the query through as text", async () => {
    await request(app.getHttpServer()).get("/fact/subtypes?uid=730044");

    expect(factsService.getSubtypes).toHaveBeenCalledWith("730044", ["500"]);
  });

  it.each([
    ["a missing uid", "/fact/subtypes", "uid is required"],
    ["a name", "/fact/subtypes?uid=abc", "uid must be a UID"],
    ["a leading zero", "/fact/qualifications/007", "uid must be a UID"],
    ["uid2 missing", "/fact/between?uid1=1", "uid2 is required"],
  ])("answers 400 for %s", async (_label, path, message) => {
    const res = await request(app.getHttpServer()).get(path);

    expect(res.status).toBe(400);
    expect(res.body.message).toContain(message);
    expect(factsService.getSubtypes).not.toHaveBeenCalled();
    expect(factsService.getQualifications).not.toHaveBeenCalled();
  });

  it("answers 400 for a fact UID that isn't text, before deleting anything", async () => {
    const res = await request(app.getHttpServer()).delete("/fact/2e9");

    expect(res.status).toBe(400);
    expect(archivistClient.deleteFact).not.toHaveBeenCalled();
  });

  it.each(["relate", "unrelate"])(
    "%s answers 400 for a JSON number in the triple",
    async (route) => {
      const res = await request(app.getHttpServer())
        .post(`/fact/${route}`)
        .send({ lh_object_uid: 1, rel_type_uid: "5935", rh_object_uid: "2" });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("lh_object_uid must be a UID");
      expect(archivistClient.relateByTriple).not.toHaveBeenCalled();
      expect(archivistClient.unrelateByTriple).not.toHaveBeenCalled();
    },
  );
});
