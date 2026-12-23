import {
  ClaritySocketClient,
  ArchivistSocketClient,
} from "@relica/websocket-clients";
import {
  ADMIN_REQUIRED_MESSAGE,
  CREATE_DENIED_MESSAGE,
  ResolveInputSchema,
  SuggestSupertypeInputSchema,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { PortalGateway } from "./portal.gateway";
import { CollectionsService } from "../shared/services/collections.service";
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
      visibleCollections: ["11", "22"],
      defaultCollectionId: "11",
      ...overrides,
    });
  };
  /** A session that may run methods (#1454): it has a username and person. */
  const setConnectedCaller = (
    client: any,
    overrides: Record<string, any> = {},
  ) =>
    setConnectedClient(client, {
      username: "hugo",
      personUid: "1000000081",
      ...overrides,
    });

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
        .mockResolvedValue({ default_collection_id: "11" }),
    };

    nousClient = {
      setPortalGateway: jest.fn(),
      askChat: jest.fn().mockResolvedValue({
        receipt: { success: true, message: "received", timestamp: 1 },
        requestId: "req-minted",
      }),
      conjureDefinition: jest.fn().mockResolvedValue({
        definition: "is a car that prioritises performance",
        metadata: { supertypeUID: "730044", newKindName: "hot hatch" },
      }),
    };

    prismClient = {
      setPortalGateway: jest.fn(),
    };

    archivistClient = {
      getPublicCollectionUids: jest.fn().mockResolvedValue(["22", "33"]),
      executeQuery: jest.fn().mockResolvedValue({ rows: [] }),
      searchText: jest.fn().mockResolvedValue({ rows: [] }),
      searchHybrid: jest.fn().mockResolvedValue({ hits: [] }),
      resolve: jest.fn().mockResolvedValue({ answers: [], judge: {} }),
      suggestSupertype: jest.fn().mockResolvedValue({ answers: [], judge: {} }),
      getEntityCollections: jest.fn().mockResolvedValue([]),
      createFact: jest.fn().mockResolvedValue({ success: true }),
      updateFact: jest.fn().mockResolvedValue({ success: true }),
      submitFact: jest.fn().mockResolvedValue({ success: true }),
      validateFact: jest.fn().mockResolvedValue({ valid: true }),
      submitFactBatch: jest.fn().mockResolvedValue({ success: true }),
    };

    clarityClient = {
      persistFacts: jest.fn().mockResolvedValue({ success: true }),
    };

    collectionScopeService = {
      resolveForJwt: jest.fn().mockResolvedValue({
        visibleCollections: ["11", "22", "33"],
        defaultCollectionId: "11",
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
      new CollectionsService(archivistClient as any, shutterClient as any),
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
    (
      archivistClient.getPublicCollectionUids as jest.Mock
    ).mockResolvedValueOnce([]);

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "guest-jwt-token" }, "auth-guest", "auth"),
    );

    expect(response.success).toBe(true);
    expect(
      collectionScopeService.resolveForJwt as jest.Mock,
    ).not.toHaveBeenCalled();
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
      visibleCollections: ["11"],
      defaultCollectionId: "11",
    });
    (gateway as any).socketTokens.set("old-socket-token", {
      userId: "7",
      createdAt: Date.now(),
    });

    (collectionScopeService.resolveForJwt as jest.Mock).mockResolvedValueOnce({
      visibleCollections: ["44", "55"],
      defaultCollectionId: "44",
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
      visibleCollections: ["11"],
      defaultCollectionId: "11",
    });
    (gateway as any).socketTokens.set("old-socket-token", {
      userId: "7",
      createdAt: Date.now(),
    });

    (collectionScopeService.resolveForJwt as jest.Mock).mockResolvedValueOnce({
      visibleCollections: ["11", "22"],
      defaultCollectionId: "11",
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
      visibleCollections: ["1", "2"],
      defaultCollectionId: "1",
    });
    (gateway as any).socketTokens.set("old-socket-token", {
      userId: "7",
      createdAt: Date.now(),
    });

    (collectionScopeService.resolveForJwt as jest.Mock).mockResolvedValueOnce({
      visibleCollections: ["777", "888"],
      defaultCollectionId: "777",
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
    expect(refreshedClient?.visibleCollections).toEqual(["777", "888"]);
    expect(refreshedClient?.defaultCollectionId).toBe("777");
  });

  it("stores personUid on the WS session and echoes it in the auth ack (#1019)", async () => {
    const client = createClient("socket-person-uid");

    (collectionScopeService.resolveForJwt as jest.Mock).mockResolvedValueOnce({
      visibleCollections: ["11", "22"],
      defaultCollectionId: "11",
      personUid: "1000000081",
    });

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "jwt-token" }, "auth-person-uid", "auth"),
    );

    expect(response.success).toBe(true);
    const stored = (gateway as any).connectedClients.get(client.id);
    expect(stored?.personUid).toBe("1000000081");
    expect((response.data as any)?.personUid).toBe("1000000081");
  });

  it("stores null personUid when scope resolution has no mapping (#1019)", async () => {
    const client = createClient("socket-person-uid-null");

    // Default resolveForJwt mock carries no personUid — pre-#1019 shape.
    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "jwt-token" }, "auth-person-uid-null", "auth"),
    );

    expect(response.success).toBe(true);
    const stored = (gateway as any).connectedClients.get(client.id);
    expect(stored?.personUid).toBeNull();
    expect((response.data as any)?.personUid).toBeNull();
  });

  it("failed re-auth leaves client unauthenticated (fail closed)", async () => {
    const client = createClient("socket-reauth-fail");

    (gateway as any).connectedClients.set(client.id, {
      userId: "7",
      environmentId: "12",
      socketToken: "old-socket-token",
      socket: client,
      visibleCollections: ["11"],
      defaultCollectionId: "11",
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

  // -------------------------------------------------------------------------
  // On-behalf-of credential retention (#987)
  // -------------------------------------------------------------------------

  // A three-segment string, matching the shape of the enriched access token
  // viewfinder actually presents.
  const REAL_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiI3In0.c2lnbmF0dXJl";

  it("retains the session JWT so it can be forwarded on-behalf-of", async () => {
    const client = createClient("socket-jwt-store");

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: REAL_JWT }, "auth-jwt-store", "auth"),
    );

    expect(response.success).toBe(true);
    expect((gateway as any).connectedClients.get(client.id).jwt).toBe(REAL_JWT);
  });

  it("never returns the retained JWT in the auth ack", async () => {
    const client = createClient("socket-jwt-leak");

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: REAL_JWT }, "auth-jwt-leak", "auth"),
    );

    expect(JSON.stringify(response.data)).not.toContain(REAL_JWT);
  });

  it("does not retain a credential for guest sessions", async () => {
    const client = createClient("socket-jwt-guest");
    (shutterClient.validateToken as jest.Mock).mockResolvedValueOnce({
      valid: true,
      user: { userId: "guest", guest: true },
    });

    await gateway.handleAuth(
      client as any,
      createMessage({ jwt: REAL_JWT }, "auth-jwt-guest", "auth"),
    );

    const stored = (gateway as any).connectedClients.get(client.id);
    expect(stored.isGuest).toBe(true);
    expect(stored.jwt).toBeUndefined();
  });

  // An srt_ machine token validates to a principal with no visibleCollections,
  // so forwarding it would make every downstream read silently return empty.
  // WS auth still succeeds (scope is re-resolved server-side); only the
  // forwardable credential is withheld.
  it("does not retain an srt_ machine token", async () => {
    const client = createClient("socket-jwt-srt");

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "srt_abc.def.ghi" }, "auth-jwt-srt", "auth"),
    );

    expect(response.success).toBe(true);
    expect(
      (gateway as any).connectedClients.get(client.id).jwt,
    ).toBeUndefined();
  });

  it("does not retain a malformed non-JWT credential", async () => {
    const client = createClient("socket-jwt-malformed");

    const response = await gateway.handleAuth(
      client as any,
      createMessage({ jwt: "not-a-jwt" }, "auth-jwt-malformed", "auth"),
    );

    expect(response.success).toBe(true);
    expect(
      (gateway as any).connectedClients.get(client.id).jwt,
    ).toBeUndefined();
  });

  // Access tokens live 15 minutes and viewfinder re-auths the same socket after
  // a refresh. If the stored token were not replaced, NOUS would be handed an
  // expired credential with no error to explain it.
  it("overwrites the retained JWT on re-auth", async () => {
    const client = createClient("socket-jwt-reauth");
    const refreshedJwt =
      "eyJhbGciOiJIUzI1NiJ9.eyJ1c2VySWQiOiI3In0.cmVmcmVzaGVk";

    await gateway.handleAuth(
      client as any,
      createMessage({ jwt: REAL_JWT }, "auth-jwt-reauth-1", "auth"),
    );
    expect((gateway as any).connectedClients.get(client.id).jwt).toBe(REAL_JWT);

    await gateway.handleAuth(
      client as any,
      createMessage({ jwt: refreshedJwt }, "auth-jwt-reauth-2", "auth"),
    );

    expect((gateway as any).connectedClients.get(client.id).jwt).toBe(
      refreshedJwt,
    );
  });

  it("clears the retained JWT when the client disconnects", async () => {
    const client = createClient("socket-jwt-disconnect");

    await gateway.handleAuth(
      client as any,
      createMessage({ jwt: REAL_JWT }, "auth-jwt-disconnect", "auth"),
    );
    expect((gateway as any).connectedClients.get(client.id).jwt).toBe(REAL_JWT);

    (gateway as any).cleanupClientState(client);

    expect((gateway as any).connectedClients.has(client.id)).toBe(false);
  });

  it("asks NOUS for the asking socket, with the caller's credential", async () => {
    const client = createClient("socket-chat-ok");
    setConnectedClient(client, { jwt: REAL_JWT, environmentId: "12" });

    const response = await gateway.handleChatUserInput(
      client as any,
      createMessage(
        { message: "what is a physical object?" },
        "chat-ok",
        "chat/user-input",
      ),
    );

    expect(response.success).toBe(true);
    const [socketId, sent] = (nousClient.askChat as jest.Mock).mock.calls[0];
    expect(socketId).toBe(client.id);
    expect(sent.auth).toEqual({ jwt: REAL_JWT });
    expect(sent.userId).toBe("7");
    expect(sent.message).toBe("what is a physical object?");
    expect(sent.context.environmentId).toBe("12");
  });

  it("returns the correlation id in the ack", async () => {
    const client = createClient("socket-chat-ack");
    setConnectedClient(client, { jwt: REAL_JWT });

    const response = await gateway.handleChatUserInput(
      client as any,
      createMessage({ message: "hi" }, "chat-ack", "chat/user-input"),
    );

    expect((response.data as any).requestId).toBe("req-minted");
  });

  it("refuses chat when the session has no forwardable credential", async () => {
    const client = createClient("socket-chat-nojwt");
    setConnectedClient(client, { jwt: undefined });

    const response = await gateway.handleChatUserInput(
      client as any,
      createMessage({ message: "hi" }, "chat-nojwt", "chat/user-input"),
    );

    expect(response.success).toBe(false);
    expect(nousClient.askChat).not.toHaveBeenCalled();
  });

  it("refuses chat for guest sessions", async () => {
    const client = createClient("socket-chat-guest");
    setConnectedClient(client, { isGuest: true, jwt: undefined });

    const response = await gateway.handleChatUserInput(
      client as any,
      createMessage({ message: "hi" }, "chat-guest", "chat/user-input"),
    );

    expect(response.success).toBe(false);
    expect(nousClient.askChat).not.toHaveBeenCalled();
  });

  // conjure-definition is the ✨ button in six Modelling forms. Since #988 it
  // reads the supertype hierarchy through Portal rather than straight at an
  // unauthenticated Archivist, so it needs the same credential chat does.
  it("forwards the caller credential on conjure-definition", async () => {
    const client = createClient("socket-conjure");
    setConnectedClient(client, { jwt: "header.payload.signature" });

    await gateway.handleConjureDefinition(
      client as any,
      createMessage(
        { supertypeUID: "730044", newKindName: "hot hatch" },
        "conjure-1",
        "conjure-definition",
      ),
    );

    expect(nousClient.conjureDefinition).toHaveBeenCalledWith(
      "730044",
      "hot hatch",
      "header.payload.signature",
      undefined,
    );
  });

  // #1111: a value of an aspect kind the form is still defining. The aspect
  // isn't in the DB yet, so the form sends its name and definition.
  it("forwards a supertype the form is still defining on conjure-definition", async () => {
    const client = createClient("socket-conjure-new");
    setConnectedClient(client, { jwt: "header.payload.signature" });
    const ripeness = {
      name: "ripeness",
      definition: "that indicates how far a fruit has developed",
    };

    await gateway.handleConjureDefinition(
      client as any,
      createMessage(
        {
          supertypeUID: "551008",
          newKindName: "unripe",
          newSupertype: ripeness,
        },
        "conjure-new",
        "conjure-definition",
      ),
    );

    expect(nousClient.conjureDefinition).toHaveBeenCalledWith(
      "551008",
      "unripe",
      "header.payload.signature",
      ripeness,
    );
  });

  it("refuses conjure-definition when the session has no forwardable credential", async () => {
    const client = createClient("socket-conjure-nojwt");
    setConnectedClient(client, { jwt: undefined });

    const response = await gateway.handleConjureDefinition(
      client as any,
      createMessage(
        { supertypeUID: "730044", newKindName: "hot hatch" },
        "conjure-nojwt",
        "conjure-definition",
      ),
    );

    // Proceeding would read in no scope and generate a definition grounded in
    // an empty hierarchy — a confident answer built on nothing.
    expect(response.success).toBe(false);
    expect(nousClient.conjureDefinition).not.toHaveBeenCalled();
  });

  it("injects resolved visible collections into execute-query requests", async () => {
    const client = createClient("socket-query-ok");
    setConnectedClient(client, { visibleCollections: ["101", "202"] });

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
      ["101", "202"],
      {
        page: 1,
        pageSize: 50,
        filterOptions: { collections: ["101", "202"] },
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

  // =====================================================
  // #1102: Portal describes the caller of a create; Archivist decides
  // =====================================================

  describe("fact creates (#1102)", () => {
    const CREATE_DENIED =
      "Write denied: your privileges do not permit adding facts to this collection";
    const callerScope = {
      visibleCollections: ["500", "600"],
      writableCollections: ["500"],
      defaultCollectionId: "500",
      isAdmin: false,
    };
    const withUser = (client: any, overrides: Record<string, any> = {}) =>
      setConnectedClient(client, {
        username: "hugo",
        visibleCollections: ["500", "600"],
        defaultCollectionId: "500",
        isGuest: false,
        ...overrides,
      });

    it("fills the default collection, stamps the username, and sends the caller's scope", async () => {
      const client = createClient("socket-create-default");
      withUser(client);

      const payload = {
        lh_object_uid: "1",
        rel_type_uid: "1146",
        rh_object_uid: "2",
        author: "someone else",
        collection_name: "Everyone's Facts",
        callerScope: {
          visibleCollections: ["1"],
          writableCollections: ["1"],
          defaultCollectionId: "1",
          isAdmin: true,
        },
      };

      const response = await gateway.handleFactCreate(
        client as any,
        createMessage(payload, "fact-create-1", "fact/create"),
      );

      expect(response.success).toBe(true);
      const [sent] = (archivistClient.createFact as jest.Mock).mock.calls[0];
      expect(sent).toMatchObject({
        collection_uid: "500",
        author: "hugo",
        callerScope,
      });
      expect(sent).not.toHaveProperty("collection_name");
    });

    it("refuses a session without a username rather than stamp the email", async () => {
      const client = createClient("socket-create-no-username");
      withUser(client, { username: undefined });

      const response = await gateway.handleFactSubmitFact(
        client as any,
        createMessage(
          { collection_uid: "500" },
          "fact-submit-1",
          "fact/submit",
        ),
      );

      expect(response.success).toBe(false);
      expect(response.error).toContain("sign in again");
      expect(archivistClient.submitFact).not.toHaveBeenCalled();
    });

    it("refuses a collection_uid that is not a number instead of writing global", async () => {
      const client = createClient("socket-create-nan");
      withUser(client);

      const response = await gateway.handleFactCreate(
        client as any,
        createMessage(
          { collection_uid: "abc" },
          "fact-create-nan",
          "fact/create",
        ),
      );

      expect(response.success).toBe(false);
      expect(response.error).toContain(
        "collection_uid must be a collection UID",
      );
      expect(archivistClient.createFact).not.toHaveBeenCalled();
    });

    it("answers Archivist's create denial as forbidden", async () => {
      const client = createClient("socket-create-denied");
      withUser(client);
      (archivistClient.createFact as jest.Mock).mockRejectedValueOnce(
        new Error(CREATE_DENIED),
      );

      const response = await gateway.handleFactCreate(
        client as any,
        createMessage(
          { collection_uid: "600" },
          "fact-create-2",
          "fact/create",
        ),
      );

      expect(response.success).toBe(false);
      expect(response.error).toBe(CREATE_DENIED);
    });

    it("a fact create and a fact update naming an unavailable thing answer a bad request with the message", async () => {
      const client = createClient("socket-unavailable");
      withUser(client);
      const refusal = new Error("1000000001 is unavailable");
      (archivistClient.createFact as jest.Mock).mockRejectedValueOnce(refusal);
      (archivistClient.updateFact as jest.Mock).mockRejectedValueOnce(refusal);

      const answers = [
        await gateway.handleFactCreate(
          client as any,
          createMessage(
            { collection_uid: "500" },
            "fact-create-unavailable",
            "fact/create",
          ),
        ),
        await gateway.handleFactUpdate(
          client as any,
          createMessage(
            { fact_uid: "1", rh_object_uid: "1000000001" },
            "fact-update-unavailable",
            "fact/update",
          ),
        ),
      ];

      for (const answer of answers) {
        expect(answer.success).toBe(false);
        expect(answer.error).toBe("1000000001 is unavailable");
      }
      await expect(
        (gateway as any).forwardDenial(async () => {
          throw refusal;
        }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        statusCode: 400,
        message: refusal.message,
      });
    });

    it("fact:validate sends the session's collections and ignores any in the request", async () => {
      const client = createClient("socket-validate");
      withUser(client);

      await gateway.handleFactValidate(
        client as any,
        createMessage(
          { lh_object_uid: "1", visibleCollections: ["700"] },
          "fact-validate-1",
          "fact:validate",
        ),
      );

      expect(archivistClient.validateFact).toHaveBeenCalledWith(
        expect.objectContaining({ lh_object_uid: "1" }),
        ["500", "600"],
      );
    });

    it("sends a batch as {facts, callerScope}, even when it arrived as a bare array", async () => {
      const client = createClient("socket-batch");
      withUser(client);

      await gateway.handleFactSubmitBatch(
        client as any,
        createMessage(
          [{ relation_uid: "1" }, { relation_uid: "2", collection_uid: "600" }],
          "batch-1",
          "fact/submit-batch",
        ),
      );

      expect(archivistClient.submitFactBatch).toHaveBeenCalledWith({
        facts: [
          expect.objectContaining({ collection_uid: "500", author: "hugo" }),
          expect.objectContaining({ collection_uid: "600", author: "hugo" }),
        ],
        callerScope,
      });
    });

    it("hands persist-facts to Clarity2 with the caller's scope", async () => {
      const client = createClient("socket-persist");
      withUser(client);

      await gateway.persistFacts(
        client as any,
        createMessage(
          {
            facts: [{ relation_uid: "1", author: "anonymous" }],
            options: { x: 1 },
          },
          "persist-1",
          "clarity/persist-facts",
        ),
      );

      expect(clarityClient.persistFacts).toHaveBeenCalledWith(
        [expect.objectContaining({ collection_uid: "500", author: "hugo" })],
        callerScope,
        { x: 1 },
      );
    });

    describe("modelling/submit (#1261)", () => {
      const model = {
        modelType: "name",
        meta: { collection: { uid: "600", name: "Owned" } },
      };

      it("hands the model to Clarity2 with the session's caller, never the payload's", async () => {
        const client = createClient("socket-submit");
        withUser(client);
        clarityClient.submitModel = jest
          .fn()
          .mockResolvedValue({ success: true, outcome: "written" });

        const response = await gateway.submitModel(
          client as any,
          createMessage(
            {
              model,
              previewKey: "k",
              author: "mallory",
              visibleCollections: ["1"],
            },
            "submit-1",
            "modelling/submit",
          ),
        );

        expect(response.success).toBe(true);
        expect(clarityClient.submitModel).toHaveBeenCalledWith({
          model,
          previewKey: "k",
          visibleCollections: ["500", "600"],
          callerScope,
          author: "hugo",
        });
      });

      it("refuses a guest before anything reaches Clarity2", async () => {
        const client = createClient("socket-submit-guest");
        withUser(client, { isGuest: true });
        clarityClient.submitModel = jest.fn();

        const response = await gateway.submitModel(
          client as any,
          createMessage({ model }, "submit-2", "modelling/submit"),
        );

        expect(response.success).toBe(false);
        expect(clarityClient.submitModel).not.toHaveBeenCalled();
      });

      it("refuses a collection that isn't a UID", async () => {
        const client = createClient("socket-submit-bad");
        withUser(client);
        clarityClient.submitModel = jest.fn();

        const response = await gateway.submitModel(
          client as any,
          createMessage(
            { model: { ...model, meta: { collection: { uid: "mine" } } } },
            "submit-3",
            "modelling/submit",
          ),
        );

        expect(response.success).toBe(false);
        expect(clarityClient.submitModel).not.toHaveBeenCalled();
      });
    });
  });

  describe("model preview (#1103)", () => {
    const model = { nature: "kind", name: "sports car", supertypes: ["40018"] };

    it("sends the session's collections, whatever the payload claims", async () => {
      const client = createClient("socket-preview");
      setConnectedClient(client, { visibleCollections: ["500", "1049"] });
      clarityClient.previewModel = jest
        .fn()
        .mockResolvedValue({ preview: { facts: [] } });

      const response = await gateway.previewModel(
        client as any,
        createMessage(
          {
            model: { ...model, visibleCollections: ["1"] },
            visibleCollections: ["2"],
          },
          "preview-1",
          "modelling/preview",
        ),
      );

      expect(response.success).toBe(true);
      expect(clarityClient.previewModel).toHaveBeenCalledWith(
        { ...model, visibleCollections: ["1"] },
        ["500", "1049"],
      );
    });

    it("lets a guest preview with the public collections", async () => {
      const client = createClient("socket-preview-guest");
      setConnectedClient(client, {
        isGuest: true,
        visibleCollections: ["1049"],
        defaultCollectionId: null,
      });
      clarityClient.previewModel = jest
        .fn()
        .mockResolvedValue({ preview: { facts: [] } });

      const response = await gateway.previewModel(
        client as any,
        createMessage({ model }, "preview-2", "modelling/preview"),
      );

      expect(response.success).toBe(true);
      expect(clarityClient.previewModel).toHaveBeenCalledWith(model, ["1049"]);
    });

    it("refuses a session with no visible collections", async () => {
      const client = createClient("socket-preview-empty");
      setConnectedClient(client, { visibleCollections: [] });
      clarityClient.previewModel = jest.fn();

      const response = await gateway.previewModel(
        client as any,
        createMessage({ model }, "preview-3", "modelling/preview"),
      );

      expect(response.success).toBe(false);
      expect(response.error).toContain("No visible collections");
      expect(clarityClient.previewModel).not.toHaveBeenCalled();
    });

    it("passes on Clarity2's unresolved-entity message", async () => {
      const client = createClient("socket-preview-unresolved");
      setConnectedClient(client);
      const message =
        "Can't use entity 1900000001: it doesn't exist or isn't visible to you";
      clarityClient.previewModel = jest
        .fn()
        .mockRejectedValue(new Error(message));

      const response = await gateway.previewModel(
        client as any,
        createMessage({ model }, "preview-4", "modelling/preview"),
      );

      expect(response.success).toBe(false);
      expect(response.error).toContain(message);
    });
  });

  describe("execute search (#1104)", () => {
    const search = (client: any, payload: any, id = "search-1") =>
      gateway.handleExecuteSearch(
        client as any,
        createMessage(payload, id, "user:executeSearch"),
      );

    it("forwards an individuals filter with the session's collections", async () => {
      const client = createClient("socket-search");
      setConnectedClient(client, { visibleCollections: ["500", "1049"] });
      const filter = { type: "individuals-of", uid: "730044" };

      const response = await search(client, {
        userId: 7,
        searchTerm: "",
        page: 2,
        pageSize: 25,
        filter,
        visibleCollections: ["1"],
      });

      expect(response.success).toBe(true);
      expect(archivistClient.searchText).toHaveBeenCalledWith(
        "",
        ["500", "1049"],
        undefined,
        25,
        2,
        filter,
      );
    });

    it("refuses a malformed filter without searching", async () => {
      const client = createClient("socket-search-bad");
      setConnectedClient(client);

      const response = await search(client, {
        userId: 7,
        searchTerm: "car",
        // a JSON number is no UID (#32)
        filter: { type: "constraint", uid: 730044 },
      });

      expect(response.success).toBe(false);
      expect(response.error).toContain("Invalid payload format");
      expect(archivistClient.searchText).not.toHaveBeenCalled();
    });

    it("answers an unauthenticated socket with an auth failure, not a schema error", async () => {
      const client = createClient("socket-search-anon");

      const response = await search(client, { searchTerm: 42 });

      expect(response.success).toBe(false);
      expect(response.error).toContain("Not authenticated");
      expect(archivistClient.searchText).not.toHaveBeenCalled();
    });

    it("refuses a session with no visible collections", async () => {
      const client = createClient("socket-search-empty");
      setConnectedClient(client, { visibleCollections: [] });

      const response = await search(client, {
        userId: 7,
        searchTerm: "car",
        filter: { type: "individuals-of", uid: "730044" },
      });

      expect(response.success).toBe(false);
      expect(response.error).toContain("No visible collections");
      expect(archivistClient.searchText).not.toHaveBeenCalled();
    });
  });

  describe("hybrid search (#959)", () => {
    const search = (client: any, payload: any, id = "hybrid-1") =>
      gateway.handleHybridSearch(
        client as any,
        createMessage(payload, id, "user:hybridSearch"),
      );

    it("forwards the input with the session's collections, never the payload's", async () => {
      const client = createClient("socket-hybrid");
      setConnectedClient(client, { visibleCollections: ["500", "1049"] });
      const filter = { type: "constraint", uid: "670122" };

      const response = await search(client, {
        userId: 7,
        query: "car",
        filter,
        valuesOf: "550003",
        limit: 5,
        visibleCollections: ["1"],
      });

      expect(response.success).toBe(true);
      expect(archivistClient.searchHybrid).toHaveBeenCalledWith(
        { query: "car", filter, valuesOf: "550003", limit: 5 },
        ["500", "1049"],
      );
    });

    it("forwards vectors: false, for names only (#965)", async () => {
      const client = createClient("socket-hybrid-names-only");
      setConnectedClient(client, { visibleCollections: ["500", "1049"] });

      const response = await search(client, {
        userId: 7,
        query: "passenger",
        vectors: false,
      });

      expect(response.success).toBe(true);
      expect(archivistClient.searchHybrid).toHaveBeenCalledWith(
        expect.objectContaining({ query: "passenger", vectors: false }),
        ["500", "1049"],
      );
    });

    it("narrows to a collection the session sees (#1217)", async () => {
      const client = createClient("socket-hybrid-narrow");
      setConnectedClient(client, { visibleCollections: ["500", "1049"] });

      const response = await search(client, {
        userId: 7,
        query: "car",
        collectionUID: "500",
      });

      expect(response.success).toBe(true);
      expect(archivistClient.searchHybrid).toHaveBeenCalledWith(
        { query: "car", collectionUID: "500" },
        ["500", "1049"],
      );
    });

    it("refuses a collection the session can't see, without searching (#1217)", async () => {
      const client = createClient("socket-hybrid-hidden");
      setConnectedClient(client, { visibleCollections: ["500", "1049"] });

      const response = await search(client, {
        userId: 7,
        query: "car",
        collectionUID: "4242",
      });

      expect(response.success).toBe(false);
      expect(response.error).toContain(
        "collectionUID 4242 is not one of your collections",
      );
      expect(archivistClient.searchHybrid).not.toHaveBeenCalled();
    });

    it("refuses a limit above 100 without searching, naming the field", async () => {
      const client = createClient("socket-hybrid-bad");
      setConnectedClient(client);

      const response = await search(client, {
        userId: 7,
        query: "car",
        limit: 500,
      });

      expect(response.success).toBe(false);
      expect(response.error).toContain("limit");
      expect(archivistClient.searchHybrid).not.toHaveBeenCalled();
    });

    it("answers an unauthenticated socket with an auth failure, not a schema error", async () => {
      const response = await search(createClient("socket-hybrid-anon"), {
        query: 42,
      });

      expect(response.success).toBe(false);
      expect(response.error).toContain("Not authenticated");
      expect(archivistClient.searchHybrid).not.toHaveBeenCalled();
    });

    it("refuses a session with no visible collections", async () => {
      const client = createClient("socket-hybrid-empty");
      setConnectedClient(client, { visibleCollections: [] });

      const response = await search(client, { userId: 7, query: "car" });

      expect(response.success).toBe(false);
      expect(response.error).toContain("No visible collections");
      expect(archivistClient.searchHybrid).not.toHaveBeenCalled();
    });
  });

  describe("resolve (#1309)", () => {
    const resolve = (client: any, payload: any, id = "resolve-1") =>
      gateway.handleResolve(
        client as any,
        createMessage(payload, id, "user:resolve"),
      );
    const mentions = [
      {
        mention: "Trinity",
        want: "individual",
        under: "990010",
        context: {
          description: "a hacker who works with Morpheus",
          related: [{ name: "Morpheus" }],
          ends: undefined,
        },
      },
    ];

    it("forwards every mention with the session's collections, never the payload's", async () => {
      const client = createClient("socket-resolve");
      setConnectedClient(client, { visibleCollections: ["500", "1049"] });

      const response = await resolve(client, {
        userId: 7,
        mentions,
        visibleCollections: ["1"],
      });

      expect(response.success).toBe(true);
      expect(archivistClient.resolve).toHaveBeenCalledWith({ mentions }, [
        "500",
        "1049",
      ]);
    });

    it("refuses a malformed request, an anonymous socket and a session with no collections", async () => {
      const client = createClient("socket-resolve-bad");
      setConnectedClient(client);
      expect(
        (
          await resolve(client, {
            userId: 7,
            mentions: [{ mention: "grey", want: "value" }],
          })
        ).error,
      ).toContain("Invalid payload format");
      expect(
        (await resolve(createClient("socket-resolve-anon"), { mentions }))
          .error,
      ).toContain("Not authenticated");
      const empty = createClient("socket-resolve-empty");
      setConnectedClient(empty, { visibleCollections: [] });
      expect((await resolve(empty, { userId: 7, mentions })).error).toContain(
        "No visible collections",
      );
      expect(archivistClient.resolve).not.toHaveBeenCalled();
    });
  });

  describe("suggest-supertype (#1427)", () => {
    const suggest = (client: any, payload: any, id = "suggest-1") =>
      gateway.handleSuggestSupertype(
        client as any,
        createMessage(payload, id, "user:suggestSupertype"),
      );
    const concepts = [
      {
        term: "hovercraft",
        definition: "a vehicle that rides on a cushion of air",
        definitionSource: "drafted",
        category: "physical-object",
        sentences: ["The hovercraft skims the bay."],
        source: "a screenplay",
      },
    ];

    it("forwards every concept with the session's collections, never the payload's", async () => {
      const client = createClient("socket-suggest");
      setConnectedClient(client, { visibleCollections: ["500", "1049"] });

      const response = await suggest(client, {
        userId: 7,
        concepts,
        visibleCollections: ["1"],
      });

      expect(response.success).toBe(true);
      expect(archivistClient.suggestSupertype).toHaveBeenCalledWith(
        { concepts },
        ["500", "1049"],
      );
    });

    it("refuses a malformed request, an anonymous socket and a session with no collections", async () => {
      const client = createClient("socket-suggest-bad");
      setConnectedClient(client);
      expect(
        (await suggest(client, { userId: 7, concepts: [{ term: "x" }] })).error,
      ).toContain("Invalid payload format");
      expect(
        (await suggest(createClient("socket-suggest-anon"), { concepts }))
          .error,
      ).toContain("Not authenticated");
      const empty = createClient("socket-suggest-empty");
      setConnectedClient(empty, { visibleCollections: [] });
      expect((await suggest(empty, { userId: 7, concepts })).error).toContain(
        "No visible collections",
      );
      expect(archivistClient.suggestSupertype).not.toHaveBeenCalled();
    });
  });

  it("passes on every field of a resolve and a suggest-supertype request", async () => {
    const client = createClient("socket-every-field");
    setConnectedClient(client);

    await gateway.handleResolve(
      client as any,
      createMessage({
        userId: 7,
        mentions: [{ mention: "Trinity", want: "individual" }],
      }),
    );
    await gateway.handleSuggestSupertype(
      client as any,
      createMessage({
        userId: 7,
        concepts: [{ term: "hovercraft", definition: "a vehicle" }],
      }),
    );

    for (const [send, schema] of [
      [archivistClient.resolve, ResolveInputSchema],
      [archivistClient.suggestSupertype, SuggestSupertypeInputSchema],
    ] as const) {
      const [[input]] = (send as jest.Mock).mock.calls;
      expect(Object.keys(input).sort()).toEqual(
        Object.keys(schema.shape).sort(),
      );
    }
  });

  it("answers an unauthenticated socket before it reads the payload", async () => {
    const client = createClient("socket-anon-malformed") as any;
    const handlers = [
      gateway.handleDeleteEntity,
      gateway.handleDeleteFact,
      gateway.handleEntityCollectionUpdate,
      gateway.handleEntityRename,
      gateway.handleEntityCollectionDelete,
    ];

    for (const handler of handlers) {
      for (const malformed of [undefined, {}, { uid: 5, entity_uid: 5 }]) {
        const response = await handler.call(
          gateway,
          client,
          createMessage(malformed),
        );
        expect([handler.name, response.error]).toEqual([
          handler.name,
          "Not authenticated",
        ]);
      }
    }
  });

  it("blocks guest sessions from write operations", async () => {
    const client = createClient("socket-guest-write");
    setConnectedClient(client, {
      isGuest: true,
      visibleCollections: ["500"],
      defaultCollectionId: null,
    });

    const response = await gateway.handleFactCreate(
      client as any,
      createMessage(
        { collection_uid: "500" },
        "fact-create-guest",
        "fact/create",
      ),
    );

    expect(response.success).toBe(false);
    expect(response.error).toContain("Guest sessions cannot write facts");
    expect(archivistClient.createFact).not.toHaveBeenCalled();
  });

  // =====================================================
  // fact:update: Portal describes the caller, Archivist decides (#1051)
  // =====================================================

  describe("fact update (#1051)", () => {
    const UPDATE_DENIED =
      "Update denied: your privileges do not permit this change";
    const updateFact = (client: any, payload: any) =>
      gateway.handleFactUpdate(
        client,
        createMessage(payload, "fact-update", "fact/update"),
      );

    it("rejects unauthenticated sockets and guests without calling Archivist", async () => {
      const anon = await updateFact(createClient("socket-update-anon"), {
        fact_uid: "1",
      });
      const guestClient = createClient("socket-update-guest");
      setConnectedClient(guestClient, {
        isGuest: true,
        visibleCollections: ["500"],
        defaultCollectionId: null,
      });
      const guest = await updateFact(guestClient, {
        fact_uid: "1",
        collection_uid: "500",
      });

      expect(anon.error).toContain("Not authenticated");
      expect(guest.success).toBe(false);
      expect(guest.error).toContain("Guest sessions cannot write facts");
      expect(archivistClient.updateFact).not.toHaveBeenCalled();
    });

    it("forwards the change with the session's scope, ignoring the client's claims", async () => {
      const client = createClient("socket-update-ok");
      setConnectedClient(client, {
        isGuest: false,
        visibleCollections: ["500", "600"],
        defaultCollectionId: "500",
      });

      const response = await updateFact(client, {
        fact_uid: "1",
        rel_type_name: "is part of",
        collection_name: "Everyone's Facts",
        callerScope: {
          visibleCollections: ["999"],
          writableCollections: ["999"],
          isAdmin: true,
        },
      });

      expect(response.success).toBe(true);
      expect(archivistClient.updateFact).toHaveBeenCalledWith(
        { fact_uid: "1", rel_type_name: "is part of" },
        {
          visibleCollections: ["500", "600"],
          writableCollections: ["500"],
          defaultCollectionId: "500",
          isAdmin: false,
        },
      );
    });

    it("leaves an absent collection absent: the fact stays where it is", async () => {
      const client = createClient("socket-update-stay");
      setConnectedClient(client, {
        isGuest: false,
        visibleCollections: ["500", "600"],
        defaultCollectionId: "500",
      });

      await updateFact(client, { fact_uid: "1", full_definition: "x" });

      const [fact] = (archivistClient.updateFact as jest.Mock).mock.calls[0];
      expect(fact).not.toHaveProperty("collection_uid");
    });

    it("refuses a number in a UID column, before Archivist (#32)", async () => {
      const client = createClient("socket-update-number");
      setConnectedClient(client, {
        isGuest: false,
        visibleCollections: ["500"],
        defaultCollectionId: "500",
      });

      const response = await updateFact(client, {
        fact_uid: "2000000001",
        rh_object_uid: 730044,
      });

      expect(JSON.stringify(response)).toContain("rh_object_uid must be a UID");
      expect(archivistClient.updateFact).not.toHaveBeenCalled();
    });

    it("passes a requested move on, for Archivist to judge", async () => {
      const client = createClient("socket-update-move");
      setConnectedClient(client, {
        isGuest: false,
        visibleCollections: ["500"],
        defaultCollectionId: "500",
      });

      await updateFact(client, {
        fact_uid: "2000000001",
        collection_uid: "600",
      });
      // null asks to make the fact global (admins only): "0" no longer does (#32)
      await updateFact(client, {
        fact_uid: "2000000001",
        collection_uid: null,
      });

      const calls = (archivistClient.updateFact as jest.Mock).mock.calls;
      expect(calls[0][0].collection_uid).toBe("600");
      expect(calls[1][0].collection_uid).toBeNull();
    });

    it("sends an updated fact to its environment, wrapped as data", async () => {
      const client = createClient("socket-update-broadcast");
      setConnectedClient(client, { environmentId: "env-1" });
      const emit = jest.fn();
      gateway.server = { to: jest.fn(() => ({ emit })) } as any;
      const updatedFact = { fact_uid: "1", full_definition: "x" };
      (archivistClient.updateFact as jest.Mock).mockResolvedValueOnce({
        success: true,
        updatedFact,
      });

      await updateFact(client, updatedFact);

      expect(gateway.server.to).toHaveBeenCalledWith("env:env-1");
      expect(emit).toHaveBeenCalledWith("fact:updated", { data: updatedFact });
    });

    it("surfaces an Archivist denial as a forbidden error, with no broadcast", async () => {
      const client = createClient("socket-update-denied");
      setConnectedClient(client, { environmentId: "env-1" });
      (archivistClient.updateFact as jest.Mock).mockRejectedValueOnce(
        new Error(UPDATE_DENIED),
      );
      const broadcast = jest.spyOn(gateway as any, "broadcastToEnvironment");

      const response = await updateFact(client, {
        fact_uid: "1",
        full_definition: "x",
      });

      expect(response.success).toBe(false);
      expect(response.error).toBe(UPDATE_DENIED);
      expect(broadcast).not.toHaveBeenCalled();
    });
  });

  // =====================================================
  // Task 6: handleEntityCollectionsGet enforcement tests
  // =====================================================

  it("passes visibleCollections to getEntityCollections", async () => {
    const client = createClient("socket-collections-ok");
    setConnectedClient(client, { visibleCollections: ["101", "202"] });

    const response = await gateway.handleEntityCollectionsGet(
      client as any,
      createMessage({}, "collections-1", "entity/collections-get"),
    );

    expect(response.success).toBe(true);
    // and the caller's scope, so Archivist marks what they may write (#1102)
    expect(archivistClient.getEntityCollections).toHaveBeenCalledWith(
      true,
      ["101", "202"],
      {
        visibleCollections: ["101", "202"],
        writableCollections: ["11"],
        defaultCollectionId: "11",
        isAdmin: false,
      },
    );
  });

  it("marks the caller's own and default collections, keeping Archivist's marks (#1312)", async () => {
    const client = createClient("socket-collections-marked");
    setConnectedClient(client, {
      visibleCollections: ["11", "202", "303"],
      ownedCollections: ["11", "303"],
    });
    archivistClient.getEntityCollections.mockResolvedValueOnce([
      { uid: "11", writable: true, isPublic: false },
      { uid: "202", writable: false, isPublic: true },
      { uid: "303", writable: true, isPublic: false },
    ]);

    const response = await gateway.handleEntityCollectionsGet(
      client as any,
      createMessage({}, "collections-3", "entity/collections-get"),
    );

    expect(response.success).toBe(true);
    expect(response.data).toEqual([
      {
        uid: "11",
        writable: true,
        isPublic: false,
        isOwned: true,
        isDefault: true,
      },
      {
        uid: "202",
        writable: false,
        isPublic: true,
        isOwned: false,
        isDefault: false,
      },
      {
        uid: "303",
        writable: true,
        isPublic: false,
        isOwned: true,
        isDefault: false,
      },
    ]);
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

  // =====================================================
  // #1326: only an admin may define, update or remove a method
  // =====================================================

  describe("method authoring (#1326, #1327)", () => {
    const ADMIN_REQUIRED = "Admin access required";
    const methods = [
      "previewDefineMethod",
      "defineMethod",
      "previewUpdateMethod",
      "updateMethodDefinition",
      "previewRemoveMethod",
      "removeMethodDefinition",
    ];
    const define = {
      name: "fx_noop",
      kindUid: "730044",
      params: [],
      dsl: "return $self",
    };

    beforeEach(() => {
      for (const name of methods)
        archivistClient[name] = jest
          .fn()
          .mockResolvedValue({ outcome: "written" });
    });

    const author = (client: any) => [
      gateway.handleMethodPreviewDefine(client, createMessage(define)),
      gateway.handleMethodDefine(
        client,
        createMessage({ ...define, key: "k" }),
      ),
      gateway.handleMethodPreviewUpdate(
        client,
        createMessage({ methodEntityUid: "9", dsl: "return $self" }),
      ),
      gateway.handleMethodUpdateDefinition(
        client,
        createMessage({ methodEntityUid: "9", dsl: "return $self", key: "k" }),
      ),
      gateway.handleMethodPreviewRemove(
        client,
        createMessage({ methodEntityUid: "9" }),
      ),
      gateway.handleMethodRemoveDefinition(
        client,
        createMessage({ methodEntityUid: "9", key: "k" }),
      ),
    ];

    const expectNothingSent = () => {
      for (const name of methods)
        expect(archivistClient[name]).not.toHaveBeenCalled();
    };

    it("refuses a signed-in non-admin on every preview and write", async () => {
      const client = createClient("socket-author-user");
      setConnectedClient(client, { isAdmin: false });

      for (const response of await Promise.all(author(client))) {
        expect(response.success).toBe(false);
        expect(response.error).toContain(ADMIN_REQUIRED);
      }
      expectNothingSent();
    });

    it("refuses guests and unauthenticated sockets", async () => {
      const guest = createClient("socket-author-guest");
      setConnectedClient(guest, {
        isGuest: true,
        visibleCollections: ["22"],
        defaultCollectionId: null,
      });
      const anon = createClient("socket-author-anon");

      for (const response of await Promise.all([
        ...author(guest),
        ...author(anon),
      ])) {
        expect(response.success).toBe(false);
      }
      expectNothingSent();
    });

    it("refuses a write without a key, sending nothing", async () => {
      const client: any = createClient("socket-author-nokey");
      setConnectedClient(client, { isAdmin: true });

      for (const response of await Promise.all([
        gateway.handleMethodDefine(client, createMessage(define)),
        gateway.handleMethodUpdateDefinition(
          client,
          createMessage({ methodEntityUid: "9", dsl: "x" }),
        ),
        gateway.handleMethodRemoveDefinition(
          client,
          createMessage({ methodEntityUid: "9" }),
        ),
      ])) {
        expect(response.success).toBe(false);
        expect(response.error).toContain("key");
      }
      expectNothingSent();
    });

    it("forwards an admin's session description and key, ignoring the payload's scope", async () => {
      const client: any = createClient("socket-author-admin");
      setConnectedClient(client, { isAdmin: true });
      const scope = {
        visibleCollections: ["11", "22"],
        writableCollections: ["11"],
        defaultCollectionId: "11",
        isAdmin: true,
      };
      const forged = { isAdmin: true, visibleCollections: ["1"] };

      for (const response of await Promise.all(
        author(client).concat(
          gateway.handleMethodPreviewDefine(
            client,
            createMessage({ ...define, callerScope: forged }),
          ),
        ),
      )) {
        expect(response.success).toBe(true);
      }

      expect(archivistClient.previewDefineMethod).toHaveBeenCalledWith(
        define,
        scope,
      );
      expect(
        archivistClient.previewDefineMethod.mock.calls[1][0],
      ).not.toHaveProperty("callerScope");
      expect(archivistClient.defineMethod).toHaveBeenCalledWith(
        define,
        scope,
        "k",
      );
      expect(archivistClient.previewUpdateMethod).toHaveBeenCalledWith(
        "9",
        { dsl: "return $self" },
        scope,
      );
      expect(archivistClient.updateMethodDefinition).toHaveBeenCalledWith(
        "9",
        { dsl: "return $self" },
        scope,
        "k",
      );
      expect(archivistClient.previewRemoveMethod).toHaveBeenCalledWith(
        "9",
        scope,
      );
      expect(archivistClient.removeMethodDefinition).toHaveBeenCalledWith(
        "9",
        scope,
        "k",
      );
    });

    it("surfaces Archivist's refusal as forbidden", async () => {
      const client = createClient("socket-author-refused");
      setConnectedClient(client, { isAdmin: true });
      archivistClient.defineMethod.mockRejectedValue(new Error(ADMIN_REQUIRED));

      const response = await gateway.handleMethodDefine(
        client as any,
        createMessage({ ...define, key: "k" }),
      );

      expect(response.success).toBe(false);
      expect(response.error).toContain(ADMIN_REQUIRED);
    });
  });

  // =====================================================
  // #1045: delete paths require auth and forward the session's delete scope
  // =====================================================

  describe("delete authorization (#1045)", () => {
    const DENIED = "Delete denied: your privileges do not permit this deletion";

    beforeEach(() => {
      archivistClient.deleteEntity = jest.fn().mockResolvedValue({
        event: "entity:deleted",
        data: { success: true },
      });
      archivistClient.deleteFact = jest
        .fn()
        .mockResolvedValue({ fact_uid: "5", success: true });
      archivistClient.removeMethodDefinition = jest
        .fn()
        .mockResolvedValue({ removed: true });
    });

    const deleteEntity = (client: any, uid = "42") =>
      gateway.handleDeleteEntity(
        client,
        createMessage({ uid, userId: 7 }, "del-entity", "user:deleteEntity"),
      );
    const deleteFact = (client: any, uid = "5") =>
      gateway.handleDeleteFact(
        client,
        createMessage({ uid, userId: 7 }, "del-fact", "user:deleteFact"),
      );

    it("rejects unauthenticated sockets without calling Archivist", async () => {
      const client = createClient("socket-del-anon");

      const entity = await deleteEntity(client as any);
      const fact = await deleteFact(client as any);
      const method = await gateway.handleMethodRemoveDefinition(
        client as any,
        createMessage({ methodEntityUid: "9" }),
      );

      for (const response of [entity, fact, method]) {
        expect(response.success).toBe(false);
        expect(response.error).toContain("Not authenticated");
      }
      expect(archivistClient.deleteEntity).not.toHaveBeenCalled();
      expect(archivistClient.deleteFact).not.toHaveBeenCalled();
      expect(archivistClient.removeMethodDefinition).not.toHaveBeenCalled();
    });

    it("rejects guest sessions", async () => {
      const client = createClient("socket-del-guest");
      setConnectedClient(client, {
        isGuest: true,
        visibleCollections: ["22"],
        defaultCollectionId: null,
      });

      const entity = await deleteEntity(client as any);
      const fact = await deleteFact(client as any);

      expect(entity.success).toBe(false);
      expect(entity.error).toContain("Guest sessions cannot delete");
      expect(fact.success).toBe(false);
      expect(archivistClient.deleteEntity).not.toHaveBeenCalled();
      expect(archivistClient.deleteFact).not.toHaveBeenCalled();
    });

    it("forwards the session scope: own collection writable, not admin", async () => {
      const client = createClient("socket-del-user");
      setConnectedClient(client);

      await deleteEntity(client as any, "42");
      await deleteFact(client as any, "5");

      const scope = {
        visibleCollections: ["11", "22"],
        writableCollections: ["11"],
        defaultCollectionId: "11",
        isAdmin: false,
      };
      expect(archivistClient.deleteEntity).toHaveBeenCalledWith("42", scope);
      expect(archivistClient.deleteFact).toHaveBeenCalledWith("5", scope);
    });

    it("ignores any scope a client puts in the payload", async () => {
      const client = createClient("socket-del-spoof");
      setConnectedClient(client);

      await gateway.handleDeleteEntity(
        client as any,
        createMessage({
          uid: "42",
          userId: 7,
          deleteScope: {
            visibleCollections: ["999"],
            writableCollections: ["999"],
            defaultCollectionId: "999",
            isAdmin: true,
          },
        }),
      );

      expect(archivistClient.deleteEntity).toHaveBeenCalledWith(
        "42",
        expect.objectContaining({
          isAdmin: false,
          writableCollections: ["11"],
        }),
      );
    });

    it("forwards the admin flag recorded at auth", async () => {
      const client = createClient("socket-del-admin");
      (shutterClient.validateToken as jest.Mock).mockResolvedValueOnce({
        valid: true,
        user: { userId: "7", username: "hugo", admin: true },
      });
      await gateway.handleAuth(
        client as any,
        createMessage({ jwt: "a.b.c" }, "auth-admin", "auth"),
      );

      await deleteEntity(client as any, "42");

      expect(archivistClient.deleteEntity).toHaveBeenCalledWith("42", {
        visibleCollections: ["11", "22", "33"],
        writableCollections: ["11"],
        defaultCollectionId: "11",
        isAdmin: true,
      });
    });

    it("records non-admins as non-admin at auth", async () => {
      const client = createClient("socket-del-nonadmin");
      await gateway.handleAuth(
        client as any,
        createMessage({ jwt: "a.b.c" }, "auth-user", "auth"),
      );

      expect((gateway as any).connectedClients.get(client.id).isAdmin).toBe(
        false,
      );
    });

    it("surfaces an Archivist denial as a forbidden error, not success", async () => {
      const client = createClient("socket-del-denied");
      setConnectedClient(client);
      (archivistClient.deleteEntity as jest.Mock).mockRejectedValueOnce(
        new Error(DENIED),
      );
      (archivistClient.deleteFact as jest.Mock).mockRejectedValueOnce(
        new Error(DENIED),
      );

      const entity = await deleteEntity(client as any);
      const fact = await deleteFact(client as any);

      for (const response of [entity, fact]) {
        expect(response.success).toBe(false);
        expect(response.error).toBe(DENIED);
      }
    });

    describe("collection delete (#1061)", () => {
      const deleteCollection = (client: any, payload: any = { uid: "77" }) =>
        gateway.handleEntityCollectionDelete(
          client,
          createMessage(payload, "del-coll", "entity:collection-delete"),
        );

      beforeEach(() => {
        archivistClient.deleteCollection = jest.fn().mockResolvedValue({
          success: true,
          affectedFacts: { count: 2, action: "deleted" },
        });
      });

      it("rejects unauthenticated sockets and guests without calling Archivist", async () => {
        const anon = await deleteCollection(createClient("socket-coll-anon"));
        const guestClient = createClient("socket-coll-guest");
        setConnectedClient(guestClient, {
          isGuest: true,
          visibleCollections: ["22"],
          defaultCollectionId: null,
        });
        const guest = await deleteCollection(guestClient);

        expect(anon.error).toContain("Not authenticated");
        expect(guest.error).toContain("Guest sessions cannot");
        expect(archivistClient.deleteCollection).not.toHaveBeenCalled();
      });

      it("forwards the uid and the session scope, ignoring payload extras", async () => {
        const client = createClient("socket-coll-user");
        setConnectedClient(client);

        await deleteCollection(client, {
          uid: "77",
          factHandling: "clear",
          deleteScope: {
            visibleCollections: ["999"],
            writableCollections: [],
            isAdmin: true,
          },
        });

        expect(archivistClient.deleteCollection).toHaveBeenCalledWith("77", {
          visibleCollections: ["11", "22"],
          writableCollections: ["11"],
          defaultCollectionId: "11",
          isAdmin: false,
        });
      });

      it("drops an owned collection, forgets its owner and updates the owner's sockets (#1288)", async () => {
        const client = createClient("socket-coll-owned");
        const otherTab = createClient("socket-coll-owned-2");
        const owned = {
          visibleCollections: ["11", "22", "77"],
          ownedCollections: ["11", "77"],
        };
        setConnectedClient(client, owned);
        setConnectedClient(otherTab, owned);
        shutterClient.removeCollectionOwner = jest
          .fn()
          .mockResolvedValue(["11"]);

        await deleteCollection(client, { uid: "77" });

        expect(archivistClient.deleteCollection).toHaveBeenCalledWith(
          "77",
          expect.objectContaining({ writableCollections: ["11", "77"] }),
        );
        expect(shutterClient.removeCollectionOwner).toHaveBeenCalledWith(
          7,
          "77",
        );
        for (const socket of [client, otherTab]) {
          const data = (gateway as any).connectedClients.get(socket.id);
          expect(data.ownedCollections).toEqual(["11"]);
          expect(data.visibleCollections).toEqual(["11", "22"]);
        }
      });

      it("rejects a uid that isn't UID text, a JSON number included (#32)", async () => {
        const client = createClient("socket-coll-bad");
        setConnectedClient(client);

        const response = await deleteCollection(client, { uid: 77 });

        expect(response.success).toBe(false);
        expect(archivistClient.deleteCollection).not.toHaveBeenCalled();
      });

      it("surfaces an Archivist denial as a forbidden error", async () => {
        const client = createClient("socket-coll-denied");
        setConnectedClient(client);
        (archivistClient.deleteCollection as jest.Mock).mockRejectedValueOnce(
          new Error(DENIED),
        );

        const response = await deleteCollection(client);

        expect(response.success).toBe(false);
        expect(response.error).toBe(DENIED);
      });
    });

    describe("collection empty (#1314)", () => {
      const emptyCollection = (client: any, payload: any) =>
        gateway.handleEntityCollectionEmpty(
          client,
          createMessage(payload, "empty-coll", "entity:collection-empty"),
        );

      beforeEach(() => {
        archivistClient.emptyCollection = jest.fn().mockResolvedValue({
          uid: "77",
          name: "Import",
          deletedFactCount: "2",
        });
      });

      // Nothing can be confirmed past a refusal since #1073, so a client's
      // `confirmReferences` is not passed on.
      it("passes the caller's scope through, and no confirmation", async () => {
        const client = createClient("socket-coll-empty");
        setConnectedClient(client, {
          visibleCollections: ["11", "22", "77"],
          ownedCollections: ["11", "77"],
        });

        await emptyCollection(client, { uid: "77", confirmReferences: true });

        expect(
          (archivistClient.emptyCollection as jest.Mock).mock.calls,
        ).toEqual([
          [
            "77",
            expect.objectContaining({ writableCollections: ["11", "77"] }),
          ],
        ]);
      });
    });

    describe("collection create (#1288)", () => {
      const createCollection = (client: any, payload: any) =>
        gateway.handleEntityCollectionCreate(
          client,
          createMessage(payload, "new-coll", "entity:collection-create"),
        );

      beforeEach(() => {
        archivistClient.createCollection = jest
          .fn()
          .mockResolvedValue({ uid: "88", name: "Import 3" });
        shutterClient.addCollectionOwner = jest
          .fn()
          .mockResolvedValue(["11", "88"]);
      });

      it("creates it with the session's author, records the owner and updates every socket", async () => {
        const client = createClient("socket-new-coll");
        const otherTab = createClient("socket-new-coll-2");
        setConnectedClient(client, {
          username: "benson",
          ownedCollections: ["11"],
        });
        setConnectedClient(otherTab, { ownedCollections: ["11"] });

        const response = await createCollection(client, {
          name: " Import 3 ",
          author: "someone else",
        });

        expect(response.success).toBe(true);
        expect(archivistClient.createCollection).toHaveBeenCalledWith({
          name: "Import 3",
          description: undefined,
          author: "benson",
        });
        expect(shutterClient.addCollectionOwner).toHaveBeenCalledWith(7, "88");
        for (const socket of [client, otherTab]) {
          const data = (gateway as any).connectedClients.get(socket.id);
          expect(data.ownedCollections).toEqual(["11", "88"]);
          expect(data.visibleCollections).toEqual(["11", "22", "88"]);
        }
      });

      it("deletes the collection again when the owner can't be recorded", async () => {
        const client = createClient("socket-new-coll-fail");
        setConnectedClient(client);
        shutterClient.addCollectionOwner = jest
          .fn()
          .mockRejectedValue(new Error("shutter down"));
        archivistClient.deleteCollection = jest.fn().mockResolvedValue({});

        const response = await createCollection(client, { name: "Import 4" });

        expect(response.success).toBe(false);
        expect(archivistClient.deleteCollection).toHaveBeenCalledWith(
          "88",
          expect.objectContaining({
            visibleCollections: ["88"],
            isAdmin: true,
          }),
        );
      });

      it("refuses guests without calling Archivist", async () => {
        const guest = createClient("socket-new-coll-guest");
        setConnectedClient(guest, { isGuest: true });

        const response = await createCollection(guest, { name: "x" });

        expect(response.success).toBe(false);
        expect(archivistClient.createCollection).not.toHaveBeenCalled();
      });
    });

    describe("collection update (#1072)", () => {
      const UPDATE_DENIED =
        "Update denied: your privileges do not permit this change";
      const updateCollection = (
        client: any,
        payload: any = { uid: "77", name: "Renamed" },
      ) =>
        gateway.handleEntityCollectionUpdate(
          client,
          createMessage(payload, "upd-coll", "entity:collection-update"),
        );

      beforeEach(() => {
        archivistClient.updateCollection = jest.fn().mockResolvedValue({
          success: true,
          collection: { uid: "77", name: "Renamed", updatedFactCount: "2" },
        });
      });

      it("rejects unauthenticated sockets and guests without calling Archivist", async () => {
        const anon = await updateCollection(createClient("socket-upd-anon"));
        const guestClient = createClient("socket-upd-guest");
        setConnectedClient(guestClient, {
          isGuest: true,
          visibleCollections: ["22"],
          defaultCollectionId: null,
        });
        const guest = await updateCollection(guestClient);

        expect(anon.error).toContain("Not authenticated");
        expect(guest.error).toContain(
          "Guest sessions cannot update collections",
        );
        expect(archivistClient.updateCollection).not.toHaveBeenCalled();
      });

      it("forwards the fields and the session scope, ignoring payload extras", async () => {
        const client = createClient("socket-upd-user");
        setConnectedClient(client);

        await updateCollection(client, {
          uid: "77",
          name: "Renamed",
          description: "d",
          callerScope: {
            visibleCollections: ["999"],
            writableCollections: ["999"],
            defaultCollectionId: "999",
            isAdmin: true,
          },
        });

        expect(archivistClient.updateCollection).toHaveBeenCalledWith(
          { uid: "77", name: "Renamed", description: "d" },
          {
            visibleCollections: ["11", "22"],
            writableCollections: ["11"],
            defaultCollectionId: "11",
            isAdmin: false,
          },
        );
      });

      it("rejects a payload without a name", async () => {
        const client = createClient("socket-upd-bad");
        setConnectedClient(client);

        const response = await updateCollection(client, { uid: "77" });

        expect(response.success).toBe(false);
        expect(archivistClient.updateCollection).not.toHaveBeenCalled();
      });

      it("surfaces an Archivist denial as a forbidden error", async () => {
        const client = createClient("socket-upd-denied");
        setConnectedClient(client);
        (archivistClient.updateCollection as jest.Mock).mockRejectedValueOnce(
          new Error(UPDATE_DENIED),
        );

        const response = await updateCollection(client);

        expect(response.success).toBe(false);
        expect(response.error).toBe(UPDATE_DENIED);
      });
    });

    describe("entity rename (#1074)", () => {
      const UPDATE_DENIED =
        "Update denied: your privileges do not permit this change";
      let emit: jest.Mock;
      const rename = (
        client: any,
        payload: any = { entity_uid: "42", new_name: " Gadget " },
      ) =>
        gateway.handleEntityRename(
          client,
          createMessage(payload, "rename", "entity:rename"),
        );

      beforeEach(() => {
        emit = jest.fn();
        gateway.server = { to: jest.fn(() => ({ emit })) } as any;
        archivistClient.renameEntity = jest.fn().mockResolvedValue({
          success: true,
          entity_uid: "42",
          new_name: "Gadget",
        });
      });

      it("rejects unauthenticated sockets and guests without calling Archivist", async () => {
        const anon = await rename(createClient("socket-ren-anon"));
        const guestClient = createClient("socket-ren-guest");
        setConnectedClient(guestClient, {
          isGuest: true,
          visibleCollections: ["22"],
          defaultCollectionId: null,
        });
        const guest = await rename(guestClient);

        expect(anon.error).toContain("Not authenticated");
        expect(guest.error).toContain("Guest sessions cannot rename entities");
        expect(archivistClient.renameEntity).not.toHaveBeenCalled();
      });

      it("forwards the trimmed name and the session scope, ignoring a payload scope", async () => {
        const client = createClient("socket-ren-user");
        setConnectedClient(client, { environmentId: "env-1" });

        await rename(client, {
          entity_uid: "42",
          new_name: " Gadget ",
          callerScope: {
            visibleCollections: ["999"],
            writableCollections: ["999"],
            defaultCollectionId: "999",
            isAdmin: true,
          },
        });

        expect(archivistClient.renameEntity).toHaveBeenCalledWith(
          "42",
          "Gadget",
          {
            visibleCollections: ["11", "22"],
            writableCollections: ["11"],
            defaultCollectionId: "11",
            isAdmin: false,
          },
        );
        expect(gateway.server.to).toHaveBeenCalledWith("env:env-1");
        expect(emit).toHaveBeenCalledWith("entity:renamed", {
          data: { entity_uid: "42", new_name: "Gadget" },
        });
      });

      it("rejects a payload without a valid entity_uid", async () => {
        const client = createClient("socket-ren-bad");
        setConnectedClient(client);

        const response = await rename(client, { new_name: "Gadget" });

        expect(response.success).toBe(false);
        expect(archivistClient.renameEntity).not.toHaveBeenCalled();
      });

      it("surfaces an Archivist denial as a forbidden error and broadcasts nothing", async () => {
        const client = createClient("socket-ren-denied");
        setConnectedClient(client, { environmentId: "env-1" });
        (archivistClient.renameEntity as jest.Mock).mockRejectedValueOnce(
          new Error(UPDATE_DENIED),
        );

        const response = await rename(client);

        expect(response.success).toBe(false);
        expect(response.error).toBe(UPDATE_DENIED);
        expect(emit).not.toHaveBeenCalled();
      });
    });
  });

  // Every environment change made through this socket is a person acting in
  // Viewfinder, and Portal says so: origin "user", stamped by Portal and never
  // read from the payload — the mirror of the agent's REST routes, which stamp
  // "agent". Before this, Viewfinder's changes carried no origin at all, which
  // consumers must read as unknown, not as the user.
  describe("environment changes are attributed to the user", () => {
    // Each payload also claims origin "agent": a client must not be able to
    // label its changes as someone else's.
    const cases: Array<[string, string, Record<string, any>]> = [
      [
        "handleSelectEntity",
        "selectEntity",
        { userId: 7, environmentId: "env-1", uid: "42" },
      ],
      [
        "handleSelectFact",
        "selectFact",
        { userId: 7, environmentId: "env-1", uid: "2000000001" },
      ],
      ["handleSelectNone", "selectNone", {}],
      [
        "handleLoadSpecializationHierarchy",
        "loadSpecializationHierarchy",
        { uid: "42", userId: 7 },
      ],
      [
        "handleGetSpecializationHierarchy",
        "loadSpecializationHierarchy",
        { uid: "42" },
      ],
      ["handleLoadEntity", "loadEntity", { uid: "42" }],
      [
        "handleClearEntities",
        "clearEnvironmentEntities",
        { userId: 7, environmentId: "env-1" },
      ],
      ["handleLoadAllRelatedFacts", "loadAllRelatedFacts", { uid: "42" }],
      ["handleLoadFactInstance", "loadFactInstance", { factUid: "2000000001" }],
      [
        "handleLoadSubtypesCone",
        "loadSubtypesCone",
        { uid: "42", userId: 7, environmentId: "env-1" },
      ],
      ["handleUnloadEntity", "unloadEntity", { uid: "42", userId: 7 }],
      [
        "handleUnloadSubtypesCone",
        "unloadSubtypesCone",
        { uid: "42", userId: 7 },
      ],
      [
        "handleLoadEntities",
        "loadMultipleEntities",
        { uids: ["42", "43"], userId: 7 },
      ],
      [
        "handleUnloadEntities",
        "unloadMultipleEntities",
        { uids: ["42", "43"], userId: 7, environmentId: "env-1" },
      ],
    ];

    it.each(cases)(
      "%s stamps origin user",
      async (handler, method, payload) => {
        const client = createClient(`socket-${handler}`);
        setConnectedClient(client, { environmentId: "env-1" });
        apertureClient[method] = jest
          .fn()
          .mockResolvedValue({ success: true, facts: [], factUids: [] });

        const response = await (gateway as any)[handler](
          client as any,
          createMessage({ ...payload, origin: "agent" }, `msg-${handler}`),
        );

        expect(response.success).toBe(true);
        const mock = apertureClient[method] as jest.Mock;
        expect(mock).toHaveBeenCalledTimes(1);
        const args = mock.mock.calls[0];
        expect(args[args.length - 1]).toBe("user");
      },
    );
  });

  describe("method script dry run (#1264)", () => {
    const steps = [
      { let: "a", target: "730044", method: "create", args: { name: "A" } },
      { target: "$a", method: "addPart", args: { partKindUid: "1" } },
    ];
    const dryRunScript = (client: any, payload: any) =>
      gateway.handleMethodDryRunScript(
        client as any,
        createMessage(payload, "script-1", "method:dry-run-script"),
      );

    const okAnswer = { ok: true, steps: [], wouldCreate: [], wouldDelete: [] };

    beforeEach(() => {
      archivistClient.dryRunMethodScript = jest
        .fn()
        .mockResolvedValue(okAnswer);
    });

    it("forwards the script with the session's scope, never the payload's", async () => {
      const client = createClient("socket-script");
      setConnectedCaller(client, { isAdmin: true });

      const response = await dryRunScript(client, {
        userId: 7,
        steps,
        collectionUid: "11",
        visibleCollections: ["1"],
        isAdmin: false,
      });

      expect(response.success).toBe(true);
      expect(archivistClient.dryRunMethodScript).toHaveBeenCalledWith({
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

    it("lets the script write into a collection the session owns (#1288)", async () => {
      const client = createClient("socket-script-owned");
      setConnectedCaller(client, {
        visibleCollections: ["11", "22", "44"],
        ownedCollections: ["11", "44"],
      });

      await dryRunScript(client, { steps, collectionUid: "44" });

      expect(archivistClient.dryRunMethodScript).toHaveBeenCalledWith(
        expect.objectContaining({
          collectionUid: "44",
          visibleCollections: ["11", "22", "44"],
          ownedCollections: ["44"],
        }),
      );
    });

    it("answers a failed step as data, not as an error", async () => {
      const client = createClient("socket-script-failed");
      setConnectedCaller(client);
      const answer = {
        ok: false,
        steps: [],
        failedStep: {
          index: 0,
          target: "730044",
          method: "create",
          message: "x",
        },
        wouldCreate: [],
        wouldDelete: [],
      };
      archivistClient.dryRunMethodScript!.mockResolvedValue(answer);

      const response = await dryRunScript(client, { steps });

      expect(response.success).toBe(true);
      expect(response.data).toEqual(answer);
    });

    it("refuses unauthenticated sockets and guests without calling Archivist", async () => {
      const anon = await dryRunScript(createClient("socket-script-anon"), {
        steps,
      });
      const guestClient = createClient("socket-script-guest");
      setConnectedCaller(guestClient, { isGuest: true });
      const guest = await dryRunScript(guestClient, { steps });

      expect(anon.success).toBe(false);
      expect(anon.error).toContain("Not authenticated");
      expect(guest.success).toBe(false);
      expect(guest.error).toContain("Guest sessions cannot dry-run");
      expect(archivistClient.dryRunMethodScript).not.toHaveBeenCalled();
    });

    it("refuses a malformed script, naming the field", async () => {
      const client = createClient("socket-script-bad");
      setConnectedCaller(client);

      const response = await dryRunScript(client, {
        steps: [{ target: "Trinity", method: "create" }],
      });

      expect(response.success).toBe(false);
      expect(response.error).toContain("steps.0.target");
      expect(archivistClient.dryRunMethodScript).not.toHaveBeenCalled();
    });

    it("surfaces an Archivist denial as a forbidden error", async () => {
      const DENIED =
        "Write denied: your privileges do not permit adding facts to this collection";
      const client = createClient("socket-script-denied");
      setConnectedCaller(client);
      archivistClient.dryRunMethodScript!.mockRejectedValue(new Error(DENIED));

      const response = await dryRunScript(client, { steps });

      expect(response.success).toBe(false);
      expect(response.error).toBe(DENIED);
    });
  });

  describe("method script commit (#1276)", () => {
    const steps = [{ let: "a", target: "730044", method: "create" }];
    const commitScript = (client: any, payload: any) =>
      gateway.handleMethodCommitScript(
        client as any,
        createMessage(payload, "commit-1", "method:commit-script"),
      );
    const committed = {
      outcome: "committed",
      steps: [],
      created: [],
      deleted: [],
      validation: { valid: true, validationErrors: [], checked: 0 },
    };

    beforeEach(() => {
      archivistClient.commitMethodScript = jest
        .fn()
        .mockResolvedValue(committed);
    });

    it("forwards the script and key with the session's scope, never the payload's", async () => {
      const client = createClient("socket-commit");
      setConnectedCaller(client, { isAdmin: true });

      const response = await commitScript(client, {
        steps,
        key: "k1",
        collectionUid: "11",
        visibleCollections: ["1"],
        isAdmin: false,
      });

      expect(response.success).toBe(true);
      expect(response.data).toEqual(committed);
      expect(archivistClient.commitMethodScript).toHaveBeenCalledWith({
        steps,
        key: "k1",
        collectionUid: "11",
        visibleCollections: ["11", "22"],
        defaultCollectionId: "11",
        ownedCollections: [],
        isAdmin: true,
        author: "hugo",
        authorUid: "1000000081",
      });
    });

    it("refuses guests and a payload without a key, without calling Archivist", async () => {
      const guestClient = createClient("socket-commit-guest");
      setConnectedCaller(guestClient, { isGuest: true });
      const guest = await commitScript(guestClient, { steps, key: "k1" });
      const client = createClient("socket-commit-nokey");
      setConnectedCaller(client);
      const noKey = await commitScript(client, { steps });

      expect(guest.success).toBe(false);
      expect(guest.error).toContain("Guest sessions cannot commit");
      expect(noKey.success).toBe(false);
      expect(noKey.error).toContain("key");
      expect(archivistClient.commitMethodScript).not.toHaveBeenCalled();
    });
  });

  describe("method callers (#1454)", () => {
    const steps = [{ target: "730044", method: "create" }];
    const HUGO = { author: "hugo", authorUid: "1000000081" };

    beforeEach(() => {
      archivistClient.invokeMethod = jest.fn().mockResolvedValue({});
      archivistClient.dryRunMethodScript = jest
        .fn()
        .mockResolvedValue({ ok: true, steps: [] });
      archivistClient.commitMethodScript = jest
        .fn()
        .mockResolvedValue({ outcome: "committed" });
      archivistClient.previewLibraryEdit = jest
        .fn()
        .mockResolvedValue({ reasons: [], key: "k" });
      archivistClient.commitLibraryEdit = jest
        .fn()
        .mockResolvedValue({ outcome: "written" });
    });

    /** The three method calls, each with the payload extras given. */
    const run = (client: any, extra: Record<string, unknown> = {}) =>
      Promise.all([
        gateway.handleMethodInvoke(
          client,
          createMessage(
            { entityUid: "1", methodName: "m", params: {}, ...extra },
            "invoke",
            "method:invoke",
          ),
        ),
        gateway.handleMethodDryRunScript(
          client,
          createMessage({ steps, ...extra }, "dry", "method:dry-run-script"),
        ),
        gateway.handleMethodCommitScript(
          client,
          createMessage(
            { steps, key: "k", ...extra },
            "commit",
            "method:commit-script",
          ),
        ),
      ]);

    it("sends the session's username and person UID with an invoke, a script dry run and a script commit", async () => {
      const client: any = createClient("socket-caller");
      setConnectedCaller(client);

      const answers = await run(client);

      expect(answers.map((a) => a.success)).toEqual([true, true, true]);
      expect(
        (archivistClient.invokeMethod as jest.Mock).mock.calls[0].at(-1),
      ).toEqual(HUGO);
      expect(archivistClient.dryRunMethodScript).toHaveBeenCalledWith(
        expect.objectContaining(HUGO),
      );
      expect(archivistClient.commitMethodScript).toHaveBeenCalledWith(
        expect.objectContaining(HUGO),
      );
    });

    it("ignores an author the payload claims", async () => {
      const client: any = createClient("socket-caller-claim");
      setConnectedCaller(client, { personUid: null });

      await run(client, { author: "mallory", authorUid: "1" });

      const expected = { author: "hugo", authorUid: null };
      expect(
        (archivistClient.invokeMethod as jest.Mock).mock.calls[0].at(-1),
      ).toEqual(expected);
      expect(archivistClient.dryRunMethodScript).toHaveBeenCalledWith(
        expect.objectContaining(expected),
      );
      expect(archivistClient.commitMethodScript).toHaveBeenCalledWith(
        expect.objectContaining(expected),
      );
    });

    it("refuses a session with no username on all three, calling Archivist for none", async () => {
      const client: any = createClient("socket-caller-none");
      setConnectedClient(client, {
        email: "hugo@example.com",
        personUid: "1000000081",
      });

      const answers = await run(client, { author: "hugo" });

      for (const answer of answers) {
        expect(answer.success).toBe(false);
        expect(answer.error).toContain("no username");
        expect(answer.error).not.toContain("@");
      }
      expect(archivistClient.invokeMethod).not.toHaveBeenCalled();
      expect(archivistClient.dryRunMethodScript).not.toHaveBeenCalled();
      expect(archivistClient.commitMethodScript).not.toHaveBeenCalled();
    });

    it("a library edit's preview and commit carry the admin's username and person UID", async () => {
      const admin: any = createClient("socket-caller-library");
      setConnectedCaller(admin, { isAdmin: true });
      const edit = { kind: "rename", uid: "730044", name: "physical thing" };

      await gateway.handleLibraryEditPreview(
        admin,
        createMessage({ edit, author: "mallory" }),
      );
      await gateway.handleLibraryEditCommit(
        admin,
        createMessage({ edit, key: "k", authorUid: "1" }),
      );

      expect(archivistClient.previewLibraryEdit).toHaveBeenCalledWith(
        expect.objectContaining({ edit, ...HUGO }),
      );
      expect(archivistClient.commitLibraryEdit).toHaveBeenCalledWith(
        expect.objectContaining({ edit, key: "k", ...HUGO }),
      );
    });

    it("a library edit by a session with no username is refused", async () => {
      const admin: any = createClient("socket-caller-library-none");
      setConnectedClient(admin, { isAdmin: true });
      const edit = { kind: "rename", uid: "730044", name: "physical thing" };

      const preview = await gateway.handleLibraryEditPreview(
        admin,
        createMessage({ edit }),
      );
      const commit = await gateway.handleLibraryEditCommit(
        admin,
        createMessage({ edit, key: "k" }),
      );

      expect([preview.success, commit.success]).toEqual([false, false]);
      expect(preview.error).toContain("no username");
      expect(archivistClient.previewLibraryEdit).not.toHaveBeenCalled();
      expect(archivistClient.commitLibraryEdit).not.toHaveBeenCalled();
    });
  });

  describe("export reads the session's collections (#1381)", () => {
    const HIDDEN =
      "An export can only read your own collections, and one of those asked for isn't";

    beforeEach(() => {
      prismClient.startBulkExport = jest.fn().mockResolvedValue({ ok: 1 });
      prismClient.getExportPreview = jest
        .fn()
        .mockResolvedValue({ recordCount: 3 });
      prismClient.getExportCreators = jest.fn().mockResolvedValue(["hugo"]);
      prismClient.getExportFactTypes = jest.fn().mockResolvedValue([]);
      prismClient.validateGelQuery = jest
        .fn()
        .mockResolvedValue({ isValid: true });
    });

    const exportRequest = (collections?: unknown) => ({
      userId: 999,
      visibleCollections: ["99"],
      criteria: { collections, creators: ["hugo"] },
      options: { format: "csv", includeMetadata: false, maxRecords: 10 },
    });

    const scoped = [
      ["startBulkExport", "handleStartBulkExport"],
      ["getExportPreview", "handleGetExportPreview"],
    ] as const;

    it.each(scoped)(
      "%s keeps the asked collections that are the caller's",
      async (method, handler) => {
        const client: any = createClient(`socket-${method}-ok`);
        setConnectedClient(client);

        const response = await gateway[handler](
          client,
          createMessage(exportRequest(["22"])),
        );

        expect(response.success).toBe(true);
        expect(prismClient[method]).toHaveBeenCalledWith({
          userId: "7",
          criteria: { collections: ["22"], creators: ["hugo"] },
          options: { format: "csv", includeMetadata: false, maxRecords: 10 },
        });
      },
    );

    it.each(scoped)(
      "%s reads the whole session scope when no collection is asked for",
      async (method, handler) => {
        const client: any = createClient(`socket-${method}-all`);
        setConnectedClient(client);

        await gateway[handler](client, createMessage(exportRequest()));

        expect(prismClient[method]).toHaveBeenCalledWith(
          expect.objectContaining({
            criteria: { collections: ["11", "22"], creators: ["hugo"] },
          }),
        );
      },
    );

    it.each(scoped)(
      "%s refuses a collection outside the caller's scope, sending nothing",
      async (method, handler) => {
        const client: any = createClient(`socket-${method}-hidden`);
        setConnectedClient(client);

        const response = await gateway[handler](
          client,
          createMessage(exportRequest(["22", "99"])),
        );

        expect(response.success).toBe(false);
        expect(response.error).toContain(HIDDEN);
        expect(prismClient[method]).not.toHaveBeenCalled();
      },
    );

    it.each([
      ["getExportCreators", "handleGetExportCreators"],
      ["getExportFactTypes", "handleGetExportFactTypes"],
    ] as const)(
      "%s sends the session's collections, not the payload's",
      async (method, handler) => {
        const client: any = createClient(`socket-${method}`);
        setConnectedClient(client);

        await gateway[handler](
          client,
          createMessage({ userId: 999, visibleCollections: [99] }),
        );

        expect(prismClient[method]).toHaveBeenCalledWith({
          userId: "7",
          visibleCollections: ["11", "22"],
        });
      },
    );

    it("stamps the session's user on a GEL check", async () => {
      const client: any = createClient("socket-validate");
      setConnectedClient(client);

      await gateway.handleValidateGelQuery(
        client,
        createMessage({ userId: 999, query: "? > 1146 > 730044" }),
      );

      expect(prismClient.validateGelQuery).toHaveBeenCalledWith({
        userId: "7",
        query: "? > 1146 > 730044",
      });
    });

    it("refuses every export action from an unauthenticated socket", async () => {
      const anon: any = createClient("socket-export-anon");

      for (const response of await Promise.all([
        gateway.handleStartBulkExport(anon, createMessage(exportRequest())),
        gateway.handleGetExportPreview(anon, createMessage(exportRequest())),
        gateway.handleGetExportCreators(anon, createMessage({})),
        gateway.handleGetExportFactTypes(anon, createMessage({})),
        gateway.handleValidateGelQuery(anon, createMessage({ query: "x" })),
      ])) {
        expect(response.success).toBe(false);
      }
      for (const method of [
        "startBulkExport",
        "getExportPreview",
        "getExportCreators",
        "getExportFactTypes",
        "validateGelQuery",
      ])
        expect(prismClient[method]).not.toHaveBeenCalled();
    });
  });

  describe("cache rebuild needs an admin (#1381)", () => {
    beforeEach(() => {
      prismClient.rebuildCache = jest
        .fn()
        .mockResolvedValue({ message: "Cache rebuild started" });
      prismClient.getCacheStatus = jest
        .fn()
        .mockResolvedValue({ status: "idle" });
    });

    it("refuses a signed-in non-admin, a guest and an unauthenticated socket", async () => {
      const user: any = createClient("socket-rebuild-user");
      setConnectedClient(user, { isAdmin: false });
      const guest: any = createClient("socket-rebuild-guest");
      setConnectedClient(guest, { isGuest: true, visibleCollections: ["22"] });
      const anon: any = createClient("socket-rebuild-anon");

      for (const client of [user, guest, anon]) {
        const response = await gateway.handleRebuildCache(
          client,
          createMessage({}),
        );
        expect(response.success).toBe(false);
      }
      const refused = await gateway.handleRebuildCache(user, createMessage({}));
      expect(refused.error).toContain("Admin access required");
      expect(prismClient.rebuildCache).not.toHaveBeenCalled();
    });

    it("starts a rebuild for an admin", async () => {
      const admin: any = createClient("socket-rebuild-admin");
      setConnectedClient(admin, { isAdmin: true });

      const response = await gateway.handleRebuildCache(
        admin,
        createMessage({}),
      );

      expect(response.success).toBe(true);
      expect(prismClient.rebuildCache).toHaveBeenCalledTimes(1);
    });

    it("still answers the cache status to anyone", async () => {
      const anon: any = createClient("socket-cache-status");

      const response = await gateway.handleGetCacheStatus(
        anon,
        createMessage({}),
      );

      expect(response.success).toBe(true);
      expect(prismClient.getCacheStatus).toHaveBeenCalledTimes(1);
    });
  });

  describe("dashboard stats (#1043)", () => {
    const snapshot = {
      counters: { hours: [], lastWrite: null },
      checks: {},
      sweeps: {},
    };

    beforeEach(() => {
      archivistClient.getStats = jest.fn().mockResolvedValue(snapshot);
      archivistClient.runStatsSweep = jest
        .fn()
        .mockResolvedValue({ name: "name-drift" });
    });

    it("answers any signed-in user with the session's scope, never the payload's", async () => {
      const user: any = createClient("socket-stats-user");
      setConnectedClient(user, { isAdmin: false });

      const response = await gateway.handleStatsGet(
        user,
        createMessage({
          checks: [{ name: "row-counts", maxAge: 60 }],
          sweeps: ["name-drift"],
          callerScope: {
            visibleCollections: ["999"],
            writableCollections: ["999"],
            isAdmin: true,
          },
        }),
      );

      expect(response.success).toBe(true);
      expect(archivistClient.getStats).toHaveBeenCalledWith({
        checks: [{ name: "row-counts", maxAge: 60 }],
        sweeps: ["name-drift"],
        callerScope: expect.objectContaining({
          visibleCollections: ["11", "22"],
          isAdmin: false,
        }),
      });
    });

    it("refuses a guest, an unauthenticated socket and a malformed request", async () => {
      const guest: any = createClient("socket-stats-guest");
      setConnectedClient(guest, { isGuest: true, visibleCollections: ["22"] });
      const anon: any = createClient("socket-stats-anon");
      const user: any = createClient("socket-stats-bad");
      setConnectedClient(user);

      for (const [client, payload] of [
        [guest, { checks: [] }],
        [anon, { checks: [] }],
        [user, { checks: [{ name: "facts-sets", maxAge: 60 }] }],
      ]) {
        const response = await gateway.handleStatsGet(
          client,
          createMessage(payload),
        );
        expect(response.success).toBe(false);
      }
      expect(archivistClient.getStats).not.toHaveBeenCalled();
    });

    it("runs a sweep for an admin only", async () => {
      const user: any = createClient("socket-sweep-user");
      setConnectedClient(user, { isAdmin: false });
      const refused = await gateway.handleStatsRunSweep(
        user,
        createMessage({ name: "name-drift" }),
      );
      expect(refused.success).toBe(false);
      expect(refused.error).toContain("Admin access required");
      expect(archivistClient.runStatsSweep).not.toHaveBeenCalled();

      const admin: any = createClient("socket-sweep-admin");
      setConnectedClient(admin, { isAdmin: true });
      const response = await gateway.handleStatsRunSweep(
        admin,
        createMessage({ name: "name-drift" }),
      );
      expect(response.success).toBe(true);
      expect(archivistClient.runStatsSweep).toHaveBeenCalledWith({
        name: "name-drift",
        callerScope: expect.objectContaining({ isAdmin: true }),
      });
    });
  });

  describe("things cut off from anything (#1397)", () => {
    const claimed = {
      visibleCollections: ["999"],
      writableCollections: ["999"],
      isAdmin: true,
    };

    beforeEach(() => {
      archivistClient.listCutOff = jest
        .fn()
        .mockResolvedValue({ breaks: [], total: 0, hidden: 0 });
      archivistClient.previewAttach = jest
        .fn()
        .mockResolvedValue({ reasons: [] });
      archivistClient.attachCutOff = jest
        .fn()
        .mockResolvedValue({ outcome: "attached" });
    });

    it("lists for any signed-in user with the session's scope, never the payload's", async () => {
      const user: any = createClient("socket-cutoff-user");
      setConnectedClient(user, { isAdmin: false });

      const response = await gateway.handleReconcileList(
        user,
        createMessage({ limit: 10, callerScope: claimed }),
      );

      expect(response.success).toBe(true);
      expect(archivistClient.listCutOff).toHaveBeenCalledWith({
        limit: 10,
        callerScope: expect.objectContaining({
          visibleCollections: ["11", "22"],
          isAdmin: false,
        }),
      });
    });

    it("previews and attaches as the session, with its username as the author", async () => {
      const user: any = createClient("socket-cutoff-attach");
      setConnectedClient(user, { isAdmin: false, username: "benson" });
      const payload = {
        breakUid: "9001",
        targetUid: "730044",
        definition: "that is collected",
        author: "someone else",
        callerScope: claimed,
      };

      expect(
        (await gateway.handleReconcilePreview(user, createMessage(payload)))
          .success,
      ).toBe(true);
      expect(
        (await gateway.handleReconcileAttach(user, createMessage(payload)))
          .success,
      ).toBe(true);
      const sent = {
        breakUid: "9001",
        targetUid: "730044",
        definition: "that is collected",
        author: "benson",
        callerScope: expect.objectContaining({
          visibleCollections: ["11", "22"],
          isAdmin: false,
        }),
      };
      expect(archivistClient.previewAttach).toHaveBeenCalledWith(sent);
      expect(archivistClient.attachCutOff).toHaveBeenCalledWith(sent);
    });

    it("refuses a guest, an unauthenticated socket, a session with no username and a malformed request", async () => {
      const guest: any = createClient("socket-cutoff-guest");
      setConnectedClient(guest, { isGuest: true, username: "guest" });
      const anon: any = createClient("socket-cutoff-anon");
      const nameless: any = createClient("socket-cutoff-nameless");
      setConnectedClient(nameless);
      const user: any = createClient("socket-cutoff-bad");
      setConnectedClient(user, { username: "benson" });
      const good = { breakUid: "9001", targetUid: "730044" };

      for (const [client, payload] of [
        [guest, good],
        [anon, good],
        [nameless, good],
        [user, { breakUid: 9001, targetUid: "730044" }],
      ]) {
        const response = await gateway.handleReconcileAttach(
          client,
          createMessage(payload),
        );
        expect(response.success).toBe(false);
      }
      expect(
        (await gateway.handleReconcileList(guest, createMessage({}))).success,
      ).toBe(false);
      expect(archivistClient.attachCutOff).not.toHaveBeenCalled();
      expect(archivistClient.listCutOff).not.toHaveBeenCalled();
    });

    it("answers Archivist's opaque denial as forbidden", async () => {
      const user: any = createClient("socket-cutoff-denied");
      setConnectedClient(user, { username: "benson" });
      archivistClient.attachCutOff = jest
        .fn()
        .mockRejectedValue(new Error(CREATE_DENIED_MESSAGE));

      const response = await gateway.handleReconcileAttach(
        user,
        createMessage({ breakUid: "9001", targetUid: "730044" }),
      );

      expect(response.success).toBe(false);
      expect(response.error).toBe(CREATE_DENIED_MESSAGE);
    });
  });

  describe("changing the library on purpose (#1340)", () => {
    const claimed = {
      visibleCollections: ["999"],
      writableCollections: ["999"],
      isAdmin: true,
    };
    const edit = { kind: "rename", uid: "730044", name: "physical thing" };

    beforeEach(() => {
      archivistClient.previewLibraryEdit = jest
        .fn()
        .mockResolvedValue({ reasons: [], key: "k" });
      archivistClient.commitLibraryEdit = jest
        .fn()
        .mockResolvedValue({ outcome: "written", created: [], deleted: [] });
    });

    it("previews and commits for an admin, with the session's scope", async () => {
      const admin: any = createClient("socket-library-admin");
      setConnectedClient(admin, { isAdmin: true, username: "ada" });

      expect(
        (
          await gateway.handleLibraryEditPreview(
            admin,
            createMessage({ edit, callerScope: claimed }),
          )
        ).success,
      ).toBe(true);
      expect(
        (
          await gateway.handleLibraryEditCommit(
            admin,
            createMessage({ edit, key: "k", callerScope: claimed }),
          )
        ).success,
      ).toBe(true);
      const callerScope = expect.objectContaining({
        visibleCollections: ["11", "22"],
        isAdmin: true,
      });
      expect(archivistClient.previewLibraryEdit).toHaveBeenCalledWith({
        edit,
        callerScope,
        author: "ada",
        authorUid: null,
      });
      expect(archivistClient.commitLibraryEdit).toHaveBeenCalledWith({
        edit,
        key: "k",
        callerScope,
        author: "ada",
        authorUid: null,
      });
    });

    it("refuses a non-admin, a guest, an unauthenticated socket and a malformed edit", async () => {
      const user: any = createClient("socket-library-user");
      setConnectedClient(user, { isAdmin: false, username: "benson" });
      const guest: any = createClient("socket-library-guest");
      setConnectedClient(guest, { isGuest: true, username: "guest" });
      const anon: any = createClient("socket-library-anon");
      const admin: any = createClient("socket-library-bad");
      setConnectedClient(admin, { isAdmin: true, username: "ada" });

      const refused = await gateway.handleLibraryEditPreview(
        user,
        createMessage({ edit }),
      );
      expect(refused.success).toBe(false);
      expect(refused.error).toBe(ADMIN_REQUIRED_MESSAGE);
      for (const [client, payload] of [
        [guest, { edit }],
        [anon, { edit }],
        [admin, { edit: { kind: "delete", uid: "1" } }],
      ]) {
        expect(
          (
            await gateway.handleLibraryEditPreview(
              client,
              createMessage(payload),
            )
          ).success,
        ).toBe(false);
      }
      expect(
        (await gateway.handleLibraryEditCommit(admin, createMessage({ edit })))
          .success,
      ).toBe(false);
      expect(archivistClient.previewLibraryEdit).not.toHaveBeenCalled();
      expect(archivistClient.commitLibraryEdit).not.toHaveBeenCalled();
    });

    it("answers Archivist's opaque denial as forbidden", async () => {
      const admin: any = createClient("socket-library-denied");
      setConnectedClient(admin, { isAdmin: true, username: "ada" });
      archivistClient.previewLibraryEdit = jest
        .fn()
        .mockRejectedValue(new Error(UPDATE_DENIED_MESSAGE));

      const response = await gateway.handleLibraryEditPreview(
        admin,
        createMessage({ edit }),
      );

      expect(response.success).toBe(false);
      expect(response.error).toBe(UPDATE_DENIED_MESSAGE);
    });
  });

  describe("setup actions answer only until setup is complete (#1381)", () => {
    const user = { username: "admin", email: "a@b.c", password: "pw" };

    beforeEach(() => {
      prismClient.isSetupComplete = jest.fn().mockResolvedValue(true);
      prismClient.startSetup = jest
        .fn()
        .mockResolvedValue({ message: "Setup sequence started" });
      prismClient.createUser = jest
        .fn()
        .mockResolvedValue({ message: "Admin user creation initiated" });
      prismClient.getSetupStatus = jest
        .fn()
        .mockResolvedValue({ status: "setup_complete" });
    });

    const setupActions = (client: any) => [
      gateway.handlePrismStartSetup(client, createMessage({})),
      gateway.handleStartSetup(client, createMessage({})),
      gateway.handlePrismCreateUser(client, createMessage(user)),
      gateway.handleCreateUser(client, createMessage(user)),
    ];

    it("refuses everyone once setup is complete, admins included", async () => {
      const admin: any = createClient("socket-setup-admin");
      setConnectedClient(admin, { isAdmin: true });
      const anon: any = createClient("socket-setup-anon");

      for (const response of await Promise.all([
        ...setupActions(admin),
        ...setupActions(anon),
      ])) {
        expect(response.success).toBe(false);
        expect(response.error).toContain("Setup is already complete");
      }
      expect(prismClient.startSetup).not.toHaveBeenCalled();
      expect(prismClient.createUser).not.toHaveBeenCalled();
    });

    it("forwards them before setup is complete, signed in or not", async () => {
      prismClient.isSetupComplete.mockResolvedValue(false);
      const anon: any = createClient("socket-setup-open");

      for (const response of await Promise.all(setupActions(anon))) {
        expect(response.success).toBe(true);
      }
      expect(prismClient.startSetup).toHaveBeenCalledTimes(2);
      expect(prismClient.createUser).toHaveBeenCalledTimes(2);
    });

    it("refuses when Prism can't say whether setup is complete", async () => {
      prismClient.isSetupComplete.mockRejectedValue(
        new Error("Prism is not connected"),
      );
      const anon: any = createClient("socket-setup-down");

      for (const response of await Promise.all(setupActions(anon))) {
        expect(response.success).toBe(false);
      }
      expect(prismClient.startSetup).not.toHaveBeenCalled();
      expect(prismClient.createUser).not.toHaveBeenCalled();
    });

    it("still answers the setup status to anyone", async () => {
      const anon: any = createClient("socket-setup-status");

      for (const response of await Promise.all([
        gateway.handleGetSetupStatus(anon, createMessage({})),
        gateway.handlePrismGetSetupStatus(anon, createMessage({})),
      ])) {
        expect(response.success).toBe(true);
      }
      expect(prismClient.isSetupComplete).not.toHaveBeenCalled();
    });
  });
  // #32: the session's scope and every UID are text. Each case here was a
  // silent failure: no error, just nothing found or the wrong environment.
  describe("UIDs are text (#32)", () => {
    it("unloads a cone in the session's environment, a UUID never turned into a number", async () => {
      const client = createClient("socket-unload-cone-env");
      setConnectedClient(client, {
        environmentId: "2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41",
      });
      (apertureClient as any).unloadSubtypesCone = jest
        .fn()
        .mockResolvedValue({ success: true });

      await gateway.handleUnloadSubtypesCone(
        client as any,
        createMessage({ uid: "730044", userId: 7 }),
      );

      const call = (apertureClient.unloadSubtypesCone as jest.Mock).mock
        .calls[0];
      expect(call[1]).toBe("730044");
      // Number() made it NaN, and Aperture fell back to the default one
      expect(call[2]).toBe("2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41");
    });

    it("searches in a scope that holds a # number, as written", async () => {
      const client = createClient("socket-hybrid-hash");
      setConnectedClient(client, { visibleCollections: ["11", "#34E-1"] });

      await gateway.handleHybridSearch(
        client as any,
        createMessage(
          { userId: 7, query: "car" },
          "hybrid-hash",
          "user:hybridSearch",
        ),
      );

      expect(archivistClient.searchHybrid).toHaveBeenCalledWith(
        expect.objectContaining({ query: "car" }),
        ["11", "#34E-1"],
      );
    });

    it("drops a number from the session's scope instead of converting it", async () => {
      const client = createClient("socket-numeric-scope");
      setConnectedClient(client, { visibleCollections: [11, "22"] });

      await gateway.handleHybridSearch(
        client as any,
        createMessage(
          { userId: 7, query: "car" },
          "hybrid-num",
          "user:hybridSearch",
        ),
      );

      expect(archivistClient.searchHybrid).toHaveBeenCalledWith(
        expect.anything(),
        ["22"],
      );
    });

    it("narrows a hybrid search by text: 44 in [11, 22, 44]", async () => {
      const client = createClient("socket-hybrid-44");
      setConnectedClient(client, { visibleCollections: ["11", "22", "44"] });

      const narrowed = await gateway.handleHybridSearch(
        client as any,
        createMessage(
          { userId: 7, query: "car", collectionUID: "44" },
          "hybrid-44",
          "user:hybridSearch",
        ),
      );
      const hidden = await gateway.handleHybridSearch(
        client as any,
        createMessage(
          { userId: 7, query: "car", collectionUID: "99" },
          "hybrid-99",
          "user:hybridSearch",
        ),
      );
      const malformed = await gateway.handleHybridSearch(
        client as any,
        createMessage(
          { userId: 7, query: "car", collectionUID: 44 },
          "hybrid-n44",
          "user:hybridSearch",
        ),
      );

      expect(narrowed.success).toBe(true);
      expect(hidden.success).toBe(false);
      expect(malformed.success).toBe(false);
      expect(archivistClient.searchHybrid).toHaveBeenCalledTimes(1);
      expect(archivistClient.searchHybrid).toHaveBeenCalledWith(
        expect.objectContaining({ collectionUID: "44" }),
        ["11", "22", "44"],
      );
    });
  });
});
