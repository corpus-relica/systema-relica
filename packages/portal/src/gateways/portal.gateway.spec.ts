import {
  ClaritySocketClient,
  ArchivistSocketClient,
} from "@relica/websocket-clients";
import { PortalGateway } from "./portal.gateway";
import { ApertureWebSocketClientService } from "../shared/services/aperture-websocket-client.service";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";
import { NousWebSocketClientService } from "../shared/services/nous-websocket-client.service";
import { PrismWebSocketClientService } from "../shared/services/prism-websocket-client.service";
import { CollectionScopeService } from "../shared/services/collection-scope.service";

type Mocked<T> = {
  [K in keyof T]?: jest.Mock;
};

describe("PortalGateway", () => {
  let gateway: PortalGateway;

  let apertureClient: Mocked<ApertureWebSocketClientService>;
  let shutterClient: Mocked<ShutterRestClientService>;
  let nousClient: Mocked<NousWebSocketClientService>;
  let prismClient: Mocked<PrismWebSocketClientService>;
  let archivistClient: Mocked<ArchivistSocketClient>;
  let clarityClient: Mocked<ClaritySocketClient>;
  let collectionScopeService: Mocked<CollectionScopeService>;

  const createClient = (id = "socket-1") => ({
    id,
    emit: jest.fn(),
    join: jest.fn(),
    leave: jest.fn(),
    broadcast: { emit: jest.fn() },
  });

  const createMessage = (payload: any, id = "msg-1", type = "test/action") => ({
    id,
    type,
    payload,
  });

  const setConnectedClient = (
    client: any,
    overrides: Record<string, any> = {},
  ) => {
    (gateway as any).connectedClients.set(client.id, {
      userId: "7",
      socket: client,
      visibleCollections: [11, 22],
      defaultCollectionId: 11,
      ...overrides,
    });
  };

  beforeEach(() => {
    apertureClient = {
      setPortalGateway: jest.fn(),
      getEnvironment: jest.fn().mockResolvedValue({ id: 12 }),
    };

    shutterClient = {
      validateToken: jest.fn().mockResolvedValue({
        valid: true,
        user: { userId: "7", username: "hugo" },
      }),
      getUserSettings: jest
        .fn()
        .mockResolvedValue({ default_collection_id: 11 }),
    };

    nousClient = {
      setPortalGateway: jest.fn(),
    };

    prismClient = {
      setPortalGateway: jest.fn(),
    };

    archivistClient = {
      getPublicCollectionUids: jest.fn().mockResolvedValue([22, 33]),
      executeQuery: jest.fn().mockResolvedValue({ rows: [] }),
      searchText: jest.fn().mockResolvedValue({ rows: [] }),
      getEntityCollections: jest.fn().mockResolvedValue([]),
      createFact: jest.fn().mockResolvedValue({ success: true }),
      updateFact: jest.fn().mockResolvedValue({ success: true }),
      submitFact: jest.fn().mockResolvedValue({ success: true }),
      submitFactBatch: jest.fn().mockResolvedValue({ success: true }),
    };

    clarityClient = {
      persistFacts: jest.fn().mockResolvedValue({ success: true }),
    };

    collectionScopeService = {
      resolveForJwt: jest.fn().mockResolvedValue({
        visibleCollections: [11, 22, 33],
        defaultCollectionId: 11,
      }),
    };

    gateway = new PortalGateway(
      apertureClient as any,
      shutterClient as any,
      nousClient as any,
      prismClient as any,
      archivistClient as any,
      clarityClient as any,
      collectionScopeService as any,
    );

    gateway.server = {} as any;
    (gateway as any).logger.log = jest.fn();
    (gateway as any).logger.debug = jest.fn();
    (gateway as any).logger.warn = jest.fn();
    (gateway as any).logger.error = jest.fn();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("fails closed on auth when visible collections cannot be resolved", async () => {
    const client = createClient("socket-auth-fail");
    (collectionScopeService.resolveForJwt as jest.Mock).mockRejectedValueOnce(
      new Error("archivist down"),
    );

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "jwt-token" }, "auth-1", "auth"),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain(
      "Failed to resolve collection visibility for session",
    );
    expect((gateway as any).connectedClients.has(client.id)).toBe(false);
  });

  it("authenticates guest JWTs without user settings scope resolution", async () => {
    const client = createClient("socket-auth-guest");
    (shutterClient.validateToken as jest.Mock).mockResolvedValueOnce({
      valid: true,
      user: { userId: "guest", guest: true, username: "guest" },
    });
    (archivistClient.getPublicCollectionUids as jest.Mock).mockResolvedValueOnce(
      [],
    );

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "guest-jwt-token" }, "auth-guest", "auth"),
    );

    expect(response.success).toBe(true);
    expect(collectionScopeService.resolveForJwt as jest.Mock).not.toHaveBeenCalled();
    expect(apertureClient.getEnvironment as jest.Mock).not.toHaveBeenCalled();
    expect(
      archivistClient.getPublicCollectionUids as jest.Mock,
    ).not.toHaveBeenCalled();

    const connectedClient = (gateway as any).connectedClients.get(client.id);
    expect(connectedClient?.isGuest).toBe(true);
    expect(connectedClient?.defaultCollectionId).toBeNull();
    expect(connectedClient?.visibleCollections).toEqual([]);
  });

  it("re-auth leaves old env room and joins new room", async () => {
    const client = createClient("socket-reauth-rooms");

    (gateway as any).connectedClients.set(client.id, {
      userId: "7",
      environmentId: "12",
      socketToken: "old-socket-token",
      socket: client,
      visibleCollections: [11],
      defaultCollectionId: 11,
    });
    (gateway as any).socketTokens.set("old-socket-token", {
      userId: "7",
      createdAt: Date.now(),
    });

    (collectionScopeService.resolveForJwt as jest.Mock).mockResolvedValueOnce({
      visibleCollections: [44, 55],
      defaultCollectionId: 44,
    });
    (apertureClient.getEnvironment as jest.Mock).mockResolvedValueOnce({
      id: 99,
    });

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "jwt-token" }, "auth-reauth-rooms", "auth"),
    );

    expect(response.success).toBe(true);
    expect(client.leave).toHaveBeenCalledWith("env:12");
    expect(client.join).toHaveBeenCalledWith("env:99");
  });

  it("removes old socket token and stores a new one on re-auth", async () => {
    const client = createClient("socket-reauth-token");

    (gateway as any).connectedClients.set(client.id, {
      userId: "7",
      environmentId: "12",
      socketToken: "old-socket-token",
      socket: client,
      visibleCollections: [11],
      defaultCollectionId: 11,
    });
    (gateway as any).socketTokens.set("old-socket-token", {
      userId: "7",
      createdAt: Date.now(),
    });

    (collectionScopeService.resolveForJwt as jest.Mock).mockResolvedValueOnce({
      visibleCollections: [11, 22],
      defaultCollectionId: 11,
    });
    (apertureClient.getEnvironment as jest.Mock).mockResolvedValueOnce({
      id: 12,
    });

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "jwt-token" }, "auth-reauth-token", "auth"),
    );
    const newToken = (response.data as { token?: string } | undefined)?.token;

    expect(response.success).toBe(true);
    expect((gateway as any).socketTokens.has("old-socket-token")).toBe(false);
    expect(newToken).toBeDefined();
    expect(newToken).not.toBe("old-socket-token");
    expect((gateway as any).socketTokens.has(newToken)).toBe(true);
  });

  it("refreshes visibleCollections and defaultCollectionId on re-auth", async () => {
    const client = createClient("socket-reauth-collections");

    (gateway as any).connectedClients.set(client.id, {
      userId: "7",
      environmentId: "12",
      socketToken: "old-socket-token",
      socket: client,
      visibleCollections: [1, 2],
      defaultCollectionId: 1,
    });
    (gateway as any).socketTokens.set("old-socket-token", {
      userId: "7",
      createdAt: Date.now(),
    });

    (collectionScopeService.resolveForJwt as jest.Mock).mockResolvedValueOnce({
      visibleCollections: [777, 888],
      defaultCollectionId: 777,
    });
    (apertureClient.getEnvironment as jest.Mock).mockResolvedValueOnce({
      id: 13,
    });

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "jwt-token" }, "auth-reauth-collections", "auth"),
    );

    expect(response.success).toBe(true);
    const refreshedClient = (gateway as any).connectedClients.get(client.id);
    expect(refreshedClient?.visibleCollections).toEqual([777, 888]);
    expect(refreshedClient?.defaultCollectionId).toBe(777);
  });

  it("failed re-auth leaves client unauthenticated (fail closed)", async () => {
    const client = createClient("socket-reauth-fail");

    (gateway as any).connectedClients.set(client.id, {
      userId: "7",
      environmentId: "12",
      socketToken: "old-socket-token",
      socket: client,
      visibleCollections: [11],
      defaultCollectionId: 11,
    });
    (gateway as any).socketTokens.set("old-socket-token", {
      userId: "7",
      createdAt: Date.now(),
    });

    (shutterClient.validateToken as jest.Mock).mockResolvedValueOnce({
      valid: false,
      user: null,
    });

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "bad-jwt" }, "auth-reauth-fail", "auth"),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain("Invalid JWT");
    expect(client.leave).toHaveBeenCalledWith("env:12");
    expect((gateway as any).connectedClients.has(client.id)).toBe(false);
    expect((gateway as any).socketTokens.has("old-socket-token")).toBe(false);
  });

  it("injects resolved visible collections into execute-query requests", async () => {
    const client = createClient("socket-query-ok");
    setConnectedClient(client, { visibleCollections: [101, 202] });

    const response = await gateway.handleExecuteQuery(
      client as any,
      createMessage(
        {
          userId: 7,
          query: "select Fact",
          page: 1,
          pageSize: 50,
        },
        "query-1",
        "portal-user/execute-query",
      ),
    );

    expect(response.success).toBe(true);
    expect(archivistClient.executeQuery).toHaveBeenCalledWith(
      "select Fact",
      [101, 202],
      {
        page: 1,
        pageSize: 50,
        filterOptions: { collections: [101, 202] },
      },
    );
  });

  it("blocks execute-query when session has no visible collections", async () => {
    const client = createClient("socket-query-denied");
    setConnectedClient(client, { visibleCollections: [] });

    const response = await gateway.handleExecuteQuery(
      client as any,
      createMessage(
        {
          userId: 7,
          query: "select Fact",
        },
        "query-2",
        "portal-user/execute-query",
      ),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain(
      "No visible collections resolved for this session",
    );
    expect(archivistClient.executeQuery).not.toHaveBeenCalled();
  });

  it("assigns default collection_uid for create-fact when omitted", async () => {
    const client = createClient("socket-create-default");
    setConnectedClient(client, {
      visibleCollections: [500, 600],
      defaultCollectionId: 500,
      isGuest: false,
    });

    const payload: Record<string, any> = {
      relation_uid: 123,
      subject_uid: 1,
      object_uid: 2,
    };

    const response = await gateway.handleFactCreate(
      client as any,
      createMessage(payload, "fact-create-1", "fact/create"),
    );

    expect(response.success).toBe(true);
    expect(payload.collection_uid).toBe(500);
    expect(archivistClient.createFact).toHaveBeenCalledWith(
      expect.objectContaining({ collection_uid: 500 }),
    );
  });

  it("blocks guest sessions from write operations", async () => {
    const client = createClient("socket-guest-write");
    setConnectedClient(client, {
      isGuest: true,
      visibleCollections: [500],
      defaultCollectionId: null,
    });

    const response = await gateway.handleFactCreate(
      client as any,
      createMessage(
        { collection_uid: 500 },
        "fact-create-guest",
        "fact/create",
      ),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain("Guest sessions cannot write facts");
    expect(archivistClient.createFact).not.toHaveBeenCalled();
  });

  it("blocks writes to collection_uids outside visibility scope", async () => {
    const client = createClient("socket-create-denied");
    setConnectedClient(client, {
      isGuest: false,
      visibleCollections: [500],
      defaultCollectionId: 500,
    });

    const response = await gateway.handleFactCreate(
      client as any,
      createMessage({ collection_uid: 999 }, "fact-create-2", "fact/create"),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain(
      "Write access denied for collection_uid 999",
    );
    expect(archivistClient.createFact).not.toHaveBeenCalled();
  });

  it("enforces collection visibility for each fact in submit-batch", async () => {
    const client = createClient("socket-batch-denied");
    setConnectedClient(client, {
      isGuest: false,
      visibleCollections: [11],
      defaultCollectionId: 11,
    });

    const response = await gateway.handleFactSubmitBatch(
      client as any,
      createMessage(
        {
          facts: [
            { relation_uid: 1, collection_uid: 11 },
            { relation_uid: 2, collection_uid: 12 },
          ],
        },
        "batch-1",
        "fact/submit-batch",
      ),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain(
      "Write access denied for collection_uid 12",
    );
    expect(archivistClient.submitFactBatch).not.toHaveBeenCalled();
  });

  // =====================================================
  // Task 5: handleFactUpdate enforcement tests
  // =====================================================

  it("blocks guest sessions from updating facts", async () => {
    const client = createClient("socket-update-guest");
    setConnectedClient(client, {
      isGuest: true,
      visibleCollections: [500],
      defaultCollectionId: null,
    });

    const response = await gateway.handleFactUpdate(
      client as any,
      createMessage(
        { fact_uid: 1, collection_uid: 500 },
        "fact-update-guest",
        "fact/update",
      ),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain("Guest sessions cannot write facts");
    expect(archivistClient.updateFact).not.toHaveBeenCalled();
  });

  it("blocks fact updates with out-of-scope collection_uid", async () => {
    const client = createClient("socket-update-denied");
    setConnectedClient(client, {
      isGuest: false,
      visibleCollections: [500],
      defaultCollectionId: 500,
    });

    const response = await gateway.handleFactUpdate(
      client as any,
      createMessage(
        { fact_uid: 1, collection_uid: 999 },
        "fact-update-denied",
        "fact/update",
      ),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain(
      "Write access denied for collection_uid 999",
    );
    expect(archivistClient.updateFact).not.toHaveBeenCalled();
  });

  it("allows fact updates with in-scope collection_uid", async () => {
    const client = createClient("socket-update-ok");
    setConnectedClient(client, {
      isGuest: false,
      visibleCollections: [500, 600],
      defaultCollectionId: 500,
    });

    const response = await gateway.handleFactUpdate(
      client as any,
      createMessage(
        { fact_uid: 1, collection_uid: 600 },
        "fact-update-ok",
        "fact/update",
      ),
    );

    expect(response.success).toBe(true);
    expect(archivistClient.updateFact).toHaveBeenCalledWith(
      expect.objectContaining({ fact_uid: 1, collection_uid: 600 }),
    );
  });

  it("assigns defaultCollectionId for fact update when collection_uid omitted", async () => {
    const client = createClient("socket-update-default");
    setConnectedClient(client, {
      isGuest: false,
      visibleCollections: [500, 600],
      defaultCollectionId: 500,
    });

    const payload: Record<string, any> = { fact_uid: 1 };

    const response = await gateway.handleFactUpdate(
      client as any,
      createMessage(payload, "fact-update-default", "fact/update"),
    );

    expect(response.success).toBe(true);
    expect(payload.collection_uid).toBe(500);
    expect(archivistClient.updateFact).toHaveBeenCalledWith(
      expect.objectContaining({ fact_uid: 1, collection_uid: 500 }),
    );
  });

  // =====================================================
  // Task 6: handleEntityCollectionsGet enforcement tests
  // =====================================================

  it("passes visibleCollections to getEntityCollections", async () => {
    const client = createClient("socket-collections-ok");
    setConnectedClient(client, { visibleCollections: [101, 202] });

    const response = await gateway.handleEntityCollectionsGet(
      client as any,
      createMessage({}, "collections-1", "entity/collections-get"),
    );

    expect(response.success).toBe(true);
    expect(archivistClient.getEntityCollections).toHaveBeenCalledWith(
      true,
      [101, 202],
    );
  });

  it("blocks getEntityCollections when session has no visible collections", async () => {
    const client = createClient("socket-collections-denied");
    setConnectedClient(client, { visibleCollections: [] });

    const response = await gateway.handleEntityCollectionsGet(
      client as any,
      createMessage({}, "collections-2", "entity/collections-get"),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain(
      "No visible collections resolved for this session",
    );
    expect(archivistClient.getEntityCollections).not.toHaveBeenCalled();
  });

  it("enforces collection visibility for clarity persist-facts payloads", async () => {
    const client = createClient("socket-persist-denied");
    setConnectedClient(client, {
      isGuest: false,
      visibleCollections: [50],
      defaultCollectionId: 50,
    });

    const response = await gateway.persistFacts(
      client as any,
      createMessage(
        {
          facts: [{ relation_uid: 1, collection_uid: 51 }],
        },
        "persist-1",
        "clarity/persist-facts",
      ),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain(
      "Write access denied for collection_uid 51",
    );
    expect(clarityClient.persistFacts).not.toHaveBeenCalled();
  });
});
