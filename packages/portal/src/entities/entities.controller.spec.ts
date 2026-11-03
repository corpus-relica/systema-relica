import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import * as request from "supertest";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import { EntitiesController } from "./entities.controller";
import { EntitiesService } from "./entities.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

describe("POST /retrieveEntities/metadata", () => {
  let app: INestApplication;
  const resolveForJwt = jest.fn();
  const getEntitiesMetadata = jest.fn();
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [EntitiesController],
      providers: [
        EntitiesService,
        { provide: ArchivistSocketClient, useValue: { getEntitiesMetadata } },
        { provide: CollectionScopeService, useValue: { resolveForJwt } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req, _res, next) => {
      if (req.headers.authorization)
        req.user = {
          jwt: req.headers.authorization,
          visibleCollections: [999],
        };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => {
    jest.clearAllMocks();
    resolveForJwt.mockImplementation(async (jwt) => ({
      visibleCollections: jwt === "alice" ? [10] : jwt === "bob" ? [20] : [],
      defaultCollectionId: 10,
    }));
    getEntitiesMetadata.mockResolvedValue({
      entities: [{ uid: 1, nature: "individual", category: "physical-object" }],
    });
  });
  it.each([
    ["alice", 10],
    ["bob", 20],
  ])(
    "resolves fresh user scope for %s and ignores supplied scope",
    async (user, scope) => {
      const res = await request(app.getHttpServer())
        .post("/retrieveEntities/metadata")
        .set("Authorization", String(user))
        .send({ uids: [1], visibleCollections: [999] });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        entities: [
          { uid: 1, nature: "individual", category: "physical-object" },
        ],
      });
      expect(resolveForJwt).toHaveBeenCalledWith(user);
      expect(getEntitiesMetadata).toHaveBeenCalledTimes(1);
      expect(getEntitiesMetadata).toHaveBeenCalledWith([1], [scope], {
        depth: true,
      });
    },
  );
  it("rejects unauthenticated requests", async () => {
    expect(
      (
        await request(app.getHttpServer())
          .post("/retrieveEntities/metadata")
          .send({ uids: [1] })
      ).status,
    ).toBe(401);
    expect(getEntitiesMetadata).not.toHaveBeenCalled();
  });
  it.each([
    {},
    { uids: [0] },
    { uids: ["1"] },
    { uids: [1.5] },
    { uids: Array(501).fill(1) },
  ])("rejects invalid input", async (body) => {
    expect(
      (
        await request(app.getHttpServer())
          .post("/retrieveEntities/metadata")
          .set("Authorization", "alice")
          .send(body)
      ).status,
    ).toBe(400);
    expect(getEntitiesMetadata).not.toHaveBeenCalled();
  });
  it("passes empty input/scope faithfully and returns empty results", async () => {
    getEntitiesMetadata.mockResolvedValue({ entities: [] });
    const res = await request(app.getHttpServer())
      .post("/retrieveEntities/metadata")
      .set("Authorization", "no-access")
      .send({ uids: [] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ entities: [] });
    expect(getEntitiesMetadata).toHaveBeenCalledWith([], [], { depth: true });
  });
  it("always asks for depth, passes it on, and ignores a body withDepth (#1401)", async () => {
    getEntitiesMetadata.mockResolvedValue({
      entities: [{ uid: 1, nature: "kind", category: "role", depth: 3 }],
    });
    const res = await request(app.getHttpServer())
      .post("/retrieveEntities/metadata")
      .set("Authorization", "alice")
      .send({ uids: [1], withDepth: false });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      entities: [{ uid: 1, nature: "kind", category: "role", depth: 3 }],
    });
    expect(getEntitiesMetadata).toHaveBeenCalledWith([1], [10], {
      depth: true,
    });
  });
  it("reports upstream failure as HTTP 502", async () => {
    getEntitiesMetadata.mockRejectedValue(new Error("internal DB detail"));
    const res = await request(app.getHttpServer())
      .post("/retrieveEntities/metadata")
      .set("Authorization", "alice")
      .send({ uids: [1] });
    expect(res.status).toBe(502);
    expect(res.body.message).toBe("Failed to retrieve entity metadata");
  });
  it("publishes the bounded schema and leaves old routes available", () => {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    const route = doc.paths["/retrieveEntities/metadata"].post!;
    expect(route.responses["200"]).toBeDefined();
    expect(route.responses["400"]).toBeDefined();
    expect(route.responses["502"]).toBeDefined();
    expect(
      (route.requestBody as any).content["application/json"].schema.properties
        .uids.maxItems,
    ).toBe(500);
    expect(doc.paths["/entities"].post).toBeDefined();
    expect(
      doc.paths["/entities/specialization-hierarchy/{uid}"].get,
    ).toBeDefined();
    expect(doc.paths["/retrieveEntity/type"].get).toBeDefined();
    expect(doc.paths["/retrieveEntity/category"].get).toBeDefined();
  });
});

// #1045: the REST entity delete forwards the session's delete scope and
// answers Archivist's opaque denial with a 403 carrying only the generic
// message.
describe("POST /entities/delete", () => {
  const DENIED = "Delete denied: your privileges do not permit this deletion";
  let app: INestApplication;
  const resolveForJwt = jest.fn();
  const deleteEntities = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [EntitiesController],
      providers: [
        EntitiesService,
        { provide: ArchivistSocketClient, useValue: { deleteEntities } },
        { provide: CollectionScopeService, useValue: { resolveForJwt } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req, _res, next) => {
      if (req.headers.authorization)
        req.user = {
          jwt: req.headers.authorization,
          isAdmin: req.headers.authorization === "admin",
        };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => {
    jest.clearAllMocks();
    resolveForJwt.mockResolvedValue({
      visibleCollections: [10, 22],
      defaultCollectionId: 10,
    });
    deleteEntities.mockResolvedValue([{ result: "success" }]);
  });

  const del = (auth: string | null, body: any = { uids: [42] }) => {
    const req = request(app.getHttpServer()).post("/entities/delete");
    return (auth ? req.set("Authorization", auth) : req).send(body);
  };

  it("rejects unauthenticated requests", async () => {
    expect((await del(null)).status).toBe(401);
    expect(deleteEntities).not.toHaveBeenCalled();
  });

  it("forwards the session scope: own collection writable", async () => {
    const res = await del("alice");

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(deleteEntities).toHaveBeenCalledWith([42], {
      visibleCollections: [10, 22],
      writableCollections: [10],
      defaultCollectionId: 10,
      isAdmin: false,
    });
  });

  it("forwards the admin flag", async () => {
    await del("admin");

    expect(deleteEntities).toHaveBeenCalledWith(
      [42],
      expect.objectContaining({ isAdmin: true }),
    );
  });

  it("answers a denial with 403 and only the generic message", async () => {
    deleteEntities.mockRejectedValue(new Error(DENIED));

    const res = await del("alice");

    expect(res.status).toBe(403);
    expect(res.body.message).toBe(DENIED);
    expect(JSON.stringify(res.body)).not.toContain("42");
  });

  it("keeps other failures as success:false", async () => {
    deleteEntities.mockRejectedValue(new Error("archivist down"));

    const res = await del("alice");

    expect(res.body).toEqual({ success: false, error: "archivist down" });
  });
});

describe("GET /retrieveEntity/collections (#1312)", () => {
  let app: INestApplication;
  const resolveForJwt = jest.fn();
  const getEntityCollections = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [EntitiesController],
      providers: [
        EntitiesService,
        { provide: ArchivistSocketClient, useValue: { getEntityCollections } },
        { provide: CollectionScopeService, useValue: { resolveForJwt } },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req, _res, next) => {
      if (req.headers.authorization)
        req.user = {
          jwt: req.headers.authorization,
          isAdmin: req.headers.authorization === "admin",
          // A claim the session doesn't back is ignored
          ownedCollections: [99],
        };
      next();
    });
    await app.init();
  });
  afterAll(async () => app.close());
  beforeEach(() => {
    jest.clearAllMocks();
    resolveForJwt.mockResolvedValue({
      visibleCollections: [10, 22, 33],
      defaultCollectionId: 10,
      ownedCollections: [10, 22],
    });
    // Archivist's marks, as it answers with a caller description
    getEntityCollections.mockResolvedValue([
      { uid: 10, name: "Own default", writable: true, isPublic: false },
      { uid: 22, name: "Owned", writable: true, isPublic: false },
      { uid: 33, name: "Library", writable: false, isPublic: true },
      { uid: 44, name: "New", writable: true, isPublic: false },
    ]);
  });

  const list = (auth: string | null) => {
    const req = request(app.getHttpServer()).get("/retrieveEntity/collections");
    return auth ? req.set("Authorization", auth) : req;
  };

  it("rejects unauthenticated requests", async () => {
    expect((await list(null)).status).toBe(401);
    expect(getEntityCollections).not.toHaveBeenCalled();
  });

  it("marks the caller's own and default collections, keeping Archivist's marks", async () => {
    const res = await list("alice");

    expect(res.status).toBe(200);
    expect(
      res.body.map((c) => [
        c.uid,
        c.isOwned,
        c.isDefault,
        c.isPublic,
        c.writable,
      ]),
    ).toEqual([
      [10, true, true, false, true],
      [22, true, false, false, true],
      [33, false, false, true, false],
      [44, false, false, false, true],
    ]);
  });

  it("sends Archivist the caller description from the session", async () => {
    await list("admin");

    expect(getEntityCollections).toHaveBeenCalledWith(true, [10, 22, 33], {
      visibleCollections: [10, 22, 33],
      writableCollections: [10, 22],
      defaultCollectionId: 10,
      isAdmin: true,
    });
  });

  it("reads ownership fresh on every request, so a new collection is owned at once", async () => {
    await list("alice");
    resolveForJwt.mockResolvedValue({
      visibleCollections: [10, 22, 33, 44],
      defaultCollectionId: 10,
      ownedCollections: [10, 22, 44],
    });

    const res = await list("alice");

    expect(res.body.find((c) => c.uid === 44)).toMatchObject({
      isOwned: true,
      isDefault: false,
    });
    expect(resolveForJwt).toHaveBeenCalledTimes(2);
  });
});
