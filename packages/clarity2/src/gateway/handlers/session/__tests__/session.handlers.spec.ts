import { describe, it, expect, jest } from "@jest/globals";
import { SessionHandlers } from "../session.handlers";

// #1161: every failure is a rejected request; #1159/#990: the caller comes
// from Portal with every request; #1102: commit hands Archivist the caller.

const actor = { userId: "7", kind: "user" };
const readContext = { visibleCollections: ["1000000000"] };

function setup() {
  const runtime = {
    init: jest.fn(async () => ({ sessionId: "s", viewModel: { vm: 1 } })),
    apply: jest.fn(async () => ({ vm: 2 })),
    get: jest.fn(async () => ({ vm: 3 })),
    list: jest.fn(async () => [{ sessionId: "s" }]),
    listProcedures: jest.fn(() => [{ id: "DNKPO" }]),
    commit: jest.fn(
      async (_id: string, _input: any, _caller: any, persist: any) =>
        persist([{ lh_object_uid: "1" }]),
    ),
    abort: jest.fn(async () => undefined),
  };
  const archivist = {
    createFactBatch: jest.fn(async (facts: any[]) => ({
      facts: facts.map((f) => ({ ...f, fact_uid: "9" })),
    })),
  };
  const handlers = new SessionHandlers(runtime as any, archivist as any);
  return { handlers, runtime, archivist };
}

describe("SessionHandlers", () => {
  it("answers a success as data", async () => {
    const { handlers, runtime } = setup();
    const response: any = await handlers.handleSessionInit(null as any, {
      id: "m1",
      payload: { procedureId: "DNKPO", prefill: {}, actor, readContext },
    });
    expect(response).toEqual({
      id: "m1",
      type: "response",
      success: true,
      data: { sessionId: "s", viewModel: { vm: 1 } },
    });
    expect(runtime.init).toHaveBeenCalledWith(
      "DNKPO",
      {},
      { actor, readContext },
    );
  });

  it("refuses a request without the caller Portal describes", async () => {
    const { handlers, runtime } = setup();
    const response: any = await handlers.handleSessionEvent(null as any, {
      id: "m2",
      payload: { sessionId: "s", event: { type: "NEXT" } },
    });
    expect(response).toMatchObject({
      success: false,
      error: expect.stringContaining("caller"),
    });
    expect(runtime.apply).not.toHaveBeenCalled();
  });

  it("answers a failure as a rejection with its reason, never as data", async () => {
    const { handlers, runtime } = setup();
    runtime.get.mockRejectedValueOnce(new Error("Session not found"));
    const response: any = await handlers.handleSessionGet(null as any, {
      id: "m3",
      payload: { sessionId: "s", actor, readContext },
    });
    expect(response).toEqual({
      id: "m3",
      type: "response",
      success: false,
      error: "Session not found",
    });
  });

  it("commits through Archivist with the author and the caller Portal described", async () => {
    const { handlers, archivist } = setup();
    const callerScope = {
      visibleCollections: ["1000000000"],
      writableCollections: ["1000000000"],
      isAdmin: false,
    };
    const response: any = await handlers.handleSessionCommit(null as any, {
      id: "m4",
      payload: {
        sessionId: "s",
        previewKey: "k",
        collectionUid: "1000000000",
        callerScope,
        author: "marc",
        actor,
        readContext,
      },
    });
    expect(response.success).toBe(true);
    expect(response.data.persistedFacts).toEqual([
      { lh_object_uid: "1", author: "marc", fact_uid: "9" },
    ]);
    expect(archivist.createFactBatch).toHaveBeenCalledWith(
      [{ lh_object_uid: "1", author: "marc" }],
      callerScope,
    );
  });

  it("refuses a commit with no collection", async () => {
    const { handlers, runtime } = setup();
    const response: any = await handlers.handleSessionCommit(null as any, {
      payload: { sessionId: "s", previewKey: "k", actor, readContext },
    });
    expect(response).toMatchObject({
      success: false,
      error: "Pick a collection to write to",
    });
    expect(runtime.commit).not.toHaveBeenCalled();
  });

  it("lists procedures and the caller's sessions", async () => {
    const { handlers } = setup();
    const procedures: any = await handlers.handleSessionListProcedures(
      null as any,
      { payload: {} },
    );
    expect(procedures.data).toEqual({ procedures: [{ id: "DNKPO" }] });
    const sessions: any = await handlers.handleSessionList(null as any, {
      payload: { actor, readContext },
    });
    expect(sessions.data).toEqual({ sessions: [{ sessionId: "s" }] });
  });
});
