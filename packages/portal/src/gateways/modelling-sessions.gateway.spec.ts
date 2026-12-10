import { PortalGateway } from "./portal.gateway";
import { ClarityActions } from "@relica/websocket-contracts";

// Modelling sessions through Portal (#1157): Portal describes the caller
// from the session and never from the payload (#990, #1159), refuses guests
// and callers without collections (#991), pushes a session's state only to
// its owner's sockets (#1161), and hands NOUS the owner's view model and
// credential for suggestions (#1170).

const REAL_JWT = "aaa.bbb.ccc";

describe("PortalGateway: modelling sessions", () => {
  let gateway: PortalGateway;
  let clarityClient: Record<string, jest.Mock>;
  let nousClient: Record<string, jest.Mock>;
  const emitted: Array<{ socketId: string; event: string; body: any }> = [];

  const client = (id: string) => ({
    id,
    emit: jest.fn(),
    join: jest.fn(),
    leave: jest.fn(),
  });
  const message = (payload: any) => ({ id: "m", type: "t", payload });
  const connect = (socket: any, overrides: Record<string, any> = {}) =>
    (gateway as any).connectedClients.set(socket.id, {
      userId: "7",
      username: "marc",
      socket,
      visibleCollections: ["11", "22"],
      defaultCollectionId: "11",
      jwt: REAL_JWT,
      ...overrides,
    });

  const viewModel = { sessionId: "s1", status: "in-progress" };

  beforeEach(() => {
    emitted.length = 0;
    clarityClient = {
      sessionInit: jest.fn().mockResolvedValue({ sessionId: "s1", viewModel }),
      sessionEvent: jest.fn().mockResolvedValue({ sessionId: "s1", viewModel }),
      sessionGet: jest.fn().mockResolvedValue({ sessionId: "s1", viewModel }),
      sessionList: jest.fn().mockResolvedValue({ sessions: [] }),
      sessionListProcedures: jest.fn().mockResolvedValue({ procedures: [] }),
      sessionCommit: jest
        .fn()
        .mockResolvedValue({ sessionId: "s1", persistedFacts: [] }),
      sessionAbort: jest.fn().mockResolvedValue({ sessionId: "s1" }),
    };
    nousClient = {
      setPortalGateway: jest.fn(),
      registerPendingRequest: jest.fn(),
      suggestForSession: jest.fn().mockResolvedValue({ success: true }),
    };
    gateway = new PortalGateway(
      { setPortalGateway: jest.fn() } as any,
      {} as any,
      nousClient as any,
      { setPortalGateway: jest.fn() } as any,
      {} as any,
      clarityClient as any,
      {} as any,
      { onOwnershipChange: jest.fn() } as any,
    );
    gateway.server = {
      to: (socketId: string) => ({
        emit: (event: string, body: any) =>
          emitted.push({ socketId, event, body }),
      }),
    } as any;
    for (const level of ["log", "debug", "warn", "error"]) {
      (gateway as any).logger[level] = jest.fn();
    }
  });

  it("starts a session as the caller the session describes, whatever the payload claims", async () => {
    const socket = client("a");
    connect(socket);
    const response = await gateway.sessionInit(
      socket as any,
      message({
        procedureId: "DNKPO",
        prefill: { "dnkpo-what": { name: "e-bike" } },
        visibleCollections: ["999"],
        actor: { userId: "1", kind: "agent" },
      }),
    );
    expect(response.success).toBe(true);
    expect(clarityClient.sessionInit).toHaveBeenCalledWith(
      "DNKPO",
      { "dnkpo-what": { name: "e-bike" } },
      {
        actor: { userId: "7", kind: "user" },
        readContext: { visibleCollections: ["11", "22"] },
      },
    );
  });

  it("refuses guests and callers without collections (#991)", async () => {
    const guest = client("g");
    connect(guest, { isGuest: true });
    const refused = await gateway.sessionInit(
      guest as any,
      message({ procedureId: "DNKPO" }),
    );
    expect(refused.success).toBe(false);
    expect(refused.error).toContain("Guest sessions cannot model");

    const empty = client("e");
    connect(empty, { visibleCollections: [] });
    const noScope = await gateway.sessionEvent(
      empty as any,
      message({ sessionId: "s1", event: { type: "NEXT" } }),
    );
    expect(noScope.success).toBe(false);
    expect(clarityClient.sessionEvent).not.toHaveBeenCalled();
  });

  it("pushes the new state to the owner's sockets and nobody else's (#1161)", async () => {
    const tab1 = client("t1");
    const tab2 = client("t2");
    const stranger = client("x");
    connect(tab1);
    connect(tab2);
    connect(stranger, { userId: "8" });
    await gateway.sessionEvent(
      tab1 as any,
      message({ sessionId: "s1", event: { type: "NEXT" } }),
    );
    expect(emitted.map((e) => e.socketId).sort()).toEqual(["t1", "t2"]);
    expect(emitted[0]).toMatchObject({
      event: ClarityActions.SESSION_STATE,
      body: { data: { sessionId: "s1", viewModel } },
    });
  });

  it("commits with the author and the caller scope from the session (#1102)", async () => {
    const socket = client("a");
    connect(socket);
    const response = await gateway.sessionCommit(
      socket as any,
      message({ sessionId: "s1", previewKey: "k", collectionUid: "11" }),
    );
    expect(response.success).toBe(true);
    expect(clarityClient.sessionCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "s1",
        previewKey: "k",
        collectionUid: "11",
        author: "marc",
        actor: { userId: "7", kind: "user" },
        readContext: { visibleCollections: ["11", "22"] },
        callerScope: expect.objectContaining({ writableCollections: ["11"] }),
      }),
    );
  });

  it("tells the owner's tabs a committed or discarded session is gone", async () => {
    const socket = client("a");
    connect(socket);
    await gateway.sessionCommit(
      socket as any,
      message({ sessionId: "s1", previewKey: "k", collectionUid: "11" }),
    );
    await gateway.sessionAbort(socket as any, message({ sessionId: "s2" }));
    expect(emitted.map((e) => e.body.data)).toEqual([
      { sessionId: "s1", viewModel: null },
      { sessionId: "s2", viewModel: null },
    ]);
  });

  it("commits to the caller's default when no collection is given", async () => {
    const socket = client("a");
    connect(socket);
    await gateway.sessionCommit(
      socket as any,
      message({ sessionId: "s1", previewKey: "k" }),
    );
    expect(clarityClient.sessionCommit).toHaveBeenCalledWith(
      expect.objectContaining({ collectionUid: "11" }),
    );
  });

  it("asks NOUS for suggestions with the owner's view model and credential (#1170)", async () => {
    const socket = client("a");
    connect(socket);
    const response = await gateway.sessionSuggest(
      socket as any,
      message({ sessionId: "s1" }),
    );
    expect(response.success).toBe(true);
    const requestId = (response.data as any).requestId;
    expect(nousClient.registerPendingRequest).toHaveBeenCalledWith(
      requestId,
      "a",
    );
    expect(nousClient.suggestForSession).toHaveBeenCalledWith({
      requestId,
      userId: "7",
      sessionId: "s1",
      viewModel,
      auth: { jwt: REAL_JWT },
    });
  });

  it("refuses suggestions without a forwardable credential", async () => {
    const socket = client("a");
    connect(socket, { jwt: undefined });
    const response = await gateway.sessionSuggest(
      socket as any,
      message({ sessionId: "s1" }),
    );
    expect(response.success).toBe(false);
    expect(nousClient.suggestForSession).not.toHaveBeenCalled();
  });
});
