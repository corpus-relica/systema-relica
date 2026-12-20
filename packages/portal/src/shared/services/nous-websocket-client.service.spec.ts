import {
  NOUSEvents,
  PortalSystemEvents,
  SessionActions,
} from "@relica/websocket-contracts";
import { NousWebSocketClientService } from "./nous-websocket-client.service";

describe("NousWebSocketClientService", () => {
  let service: NousWebSocketClientService;
  let nousClient: {
    on: jest.Mock;
    processChatInput: jest.Mock;
    suggestForSession: jest.Mock;
  };
  let handlers: Map<string, (payload: any) => void>;
  let broadcastEmit: jest.Mock;
  let targetedEmits: Map<string, jest.Mock>;
  let server: { emit: jest.Mock; to: jest.Mock };
  let warn: jest.Mock;

  const emitFor = (socketId: string): jest.Mock => {
    if (!targetedEmits.has(socketId)) {
      targetedEmits.set(socketId, jest.fn());
    }
    return targetedEmits.get(socketId)!;
  };

  const emitFromNous = (event: string, data: any) => {
    const handler = handlers.get(event);
    if (!handler) throw new Error(`no handler registered for ${event}`);
    handler({ data });
  };

  const route = (requestId: string, socketId: string) =>
    (service as any).registerPendingRequest(requestId, socketId);

  const expectNobodyReached = () => {
    expect(broadcastEmit).not.toHaveBeenCalled();
    for (const emit of targetedEmits.values()) {
      expect(emit).not.toHaveBeenCalled();
    }
  };

  beforeEach(async () => {
    handlers = new Map();
    targetedEmits = new Map();
    broadcastEmit = jest.fn();
    warn = jest.fn();

    server = {
      emit: broadcastEmit,
      to: jest.fn((socketId: string) => ({ emit: emitFor(socketId) })),
    };

    nousClient = {
      on: jest.fn((event: string, handler: (payload: any) => void) => {
        handlers.set(event, handler);
      }),
      processChatInput: jest.fn().mockResolvedValue({
        success: true,
        message: "received",
        timestamp: 1,
      }),
      suggestForSession: jest.fn().mockResolvedValue({
        success: true,
        message: "received",
        timestamp: 1,
      }),
    };

    service = new NousWebSocketClientService(nousClient as any);
    (service as any).logger.debug = jest.fn();
    (service as any).logger.warn = warn;
    (service as any).logger.error = jest.fn();

    await service.onModuleInit();
    service.setPortalGateway({ server });
  });

  it("routes a chat response to the asking socket and nobody else", () => {
    route("req-A", "socket-A");
    route("req-B", "socket-B");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "answer for A",
      requestId: "req-A",
    });

    expect(emitFor("socket-A")).toHaveBeenCalledWith(
      PortalSystemEvents.NOUS_CHAT_RESPONSE,
      { payload: { response: "answer for A", requestId: "req-A" } },
    );
    expect(emitFor("socket-B")).not.toHaveBeenCalled();
    expect(broadcastEmit).not.toHaveBeenCalled();
  });

  it("keeps two in-flight requests apart", () => {
    route("req-A", "socket-A");
    route("req-B", "socket-B");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "answer for B",
      requestId: "req-B",
    });
    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "answer for A",
      requestId: "req-A",
    });

    expect(emitFor("socket-A")).toHaveBeenCalledTimes(1);
    expect(emitFor("socket-A").mock.calls[0][1].payload.response).toBe(
      "answer for A",
    );
    expect(emitFor("socket-B")).toHaveBeenCalledTimes(1);
    expect(emitFor("socket-B").mock.calls[0][1].payload.response).toBe(
      "answer for B",
    );
  });

  it("routes chat errors to the asking socket too", () => {
    route("req-A", "socket-A");
    route("req-B", "socket-B");

    emitFromNous(NOUSEvents.CHAT_ERROR, {
      error: "agent failed",
      requestId: "req-A",
    });

    expect(emitFor("socket-A")).toHaveBeenCalledWith(
      PortalSystemEvents.NOUS_CHAT_ERROR,
      { payload: { error: "agent failed", requestId: "req-A" } },
    );
    expect(emitFor("socket-B")).not.toHaveBeenCalled();
  });

  it("does not deliver the same reply twice", () => {
    route("req-A", "socket-A");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "answer",
      requestId: "req-A",
    });
    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "answer",
      requestId: "req-A",
    });

    expect(emitFor("socket-A")).toHaveBeenCalledTimes(1);
    expect(broadcastEmit).not.toHaveBeenCalled();
  });

  it("drops an answer that carries no requestId, and logs it", () => {
    route("req-A", "socket-A");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, { response: "uncorrelated" });

    expectNobodyReached();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(PortalSystemEvents.NOUS_CHAT_RESPONSE),
    );
  });

  it("drops an answer whose requestId Portal doesn't know, and logs it", () => {
    route("req-A", "socket-A");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "stale",
      requestId: "req-vanished",
    });

    expectNobodyReached();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("req-vanished"));
  });

  it("drops an error whose requestId is missing or unknown, and logs it", () => {
    route("req-A", "socket-A");

    emitFromNous(NOUSEvents.CHAT_ERROR, { error: "no correlation" });

    expectNobodyReached();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenLastCalledWith(
      expect.stringContaining(PortalSystemEvents.NOUS_CHAT_ERROR),
    );

    emitFromNous(NOUSEvents.CHAT_ERROR, {
      error: "stale",
      requestId: "req-vanished",
    });

    expectNobodyReached();
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenLastCalledWith(
      expect.stringContaining("req-vanished"),
    );
  });

  it("sends an unroutable answer to neither of two connected sockets", () => {
    route("req-A", "socket-A");
    route("req-B", "socket-B");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "whose is this?",
      requestId: "req-C",
    });
    emitFromNous(NOUSEvents.CHAT_RESPONSE, { response: "no id at all" });

    expect(emitFor("socket-A")).not.toHaveBeenCalled();
    expect(emitFor("socket-B")).not.toHaveBeenCalled();
    expect(broadcastEmit).not.toHaveBeenCalled();
  });

  it("delivers the answer to the asker only after the receipt timed out", async () => {
    route("req-B", "socket-B");
    nousClient.processChatInput.mockRejectedValueOnce(
      new Error("Request nous.chat/user-input timed out after 30000ms"),
    );

    await expect(
      service.askChat("socket-A", { message: "a long question", userId: "7" }),
    ).rejects.toThrow("timed out");
    const requestId = nousClient.processChatInput.mock.calls[0][0].requestId;

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "the late answer",
      requestId,
    });

    expect(emitFor("socket-A")).toHaveBeenCalledWith(
      PortalSystemEvents.NOUS_CHAT_RESPONSE,
      { payload: { response: "the late answer", requestId } },
    );
    expect(emitFor("socket-B")).not.toHaveBeenCalled();
    expect(broadcastEmit).not.toHaveBeenCalled();
  });

  it("delivers a late session suggestion to its owner after the receipt timed out", async () => {
    nousClient.suggestForSession.mockRejectedValueOnce(new Error("timed out"));

    await expect(
      service.askForSuggestions("socket-A", { sessionId: "s1" } as any),
    ).rejects.toThrow("timed out");
    const requestId = nousClient.suggestForSession.mock.calls[0][0].requestId;

    emitFromNous(NOUSEvents.SESSION_SUGGESTIONS, {
      requestId,
      suggestions: [],
    });

    expect(emitFor("socket-A")).toHaveBeenCalledWith(
      SessionActions.SUGGESTIONS,
      { payload: { requestId, suggestions: [] } },
    );
    expect(broadcastEmit).not.toHaveBeenCalled();
  });

  it("registers the route before sending, so a fast answer can route", async () => {
    nousClient.processChatInput.mockImplementationOnce(async (options: any) => {
      emitFromNous(NOUSEvents.CHAT_RESPONSE, {
        response: "instant",
        requestId: options.requestId,
      });
      return { success: true, message: "received", timestamp: 1 };
    });

    const { requestId, receipt } = await service.askChat("socket-A", {
      message: "hi",
      userId: "7",
    });

    expect(receipt.success).toBe(true);
    expect(emitFor("socket-A")).toHaveBeenCalledWith(
      PortalSystemEvents.NOUS_CHAT_RESPONSE,
      { payload: { response: "instant", requestId } },
    );
  });

  it("mints a different requestId for each ask", async () => {
    const first = await service.askChat("socket-A", {
      message: "one",
      userId: "7",
    });
    const second = await service.askChat("socket-A", {
      message: "two",
      userId: "7",
    });

    expect(first.requestId).toEqual(expect.any(String));
    expect(first.requestId).not.toBe(second.requestId);
    expect(nousClient.processChatInput.mock.calls[0][0].requestId).toBe(
      first.requestId,
    );
  });

  it("drops an unroutable session suggestion, and logs it", () => {
    emitFromNous(NOUSEvents.SESSION_SUGGESTIONS, {
      requestId: "req-unknown",
      suggestions: [],
    });

    expectNobodyReached();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("req-unknown"));
  });

  it("broadcasts connection status, unwrapped", () => {
    const handler = handlers.get(NOUSEvents.CONNECTION_STATUS)!;
    handler({ message: "connected", timestamp: 1 });

    expect(broadcastEmit).toHaveBeenCalledWith(
      PortalSystemEvents.NOUS_CONNECTION_STATUS,
      { payload: { message: "connected", timestamp: 1 } },
    );
  });

  it("no longer forwards the dead nous.ai/* events", () => {
    expect(handlers.has(NOUSEvents.AI_RESPONSE)).toBe(false);
    expect(handlers.has(NOUSEvents.AI_ERROR)).toBe(false);
  });

  it("sweeps entries for requests that were never answered", () => {
    const realNow = Date.now;
    try {
      let now = 1_000_000;
      Date.now = () => now;

      route("req-stale", "socket-A");

      now += 5 * 60 * 1000 + 1;
      route("req-fresh", "socket-B");

      expect((service as any).pendingRequests.has("req-stale")).toBe(false);
      expect((service as any).pendingRequests.has("req-fresh")).toBe(true);
    } finally {
      Date.now = realNow;
    }
  });

  describe("progress events", () => {
    const progress = (requestId: string, step: number) => ({
      requestId,
      step,
      kind: "tool_call",
      tool: "search_text",
      summary: `search_text(searchTerm='car')`,
      timestamp: 1,
    });

    it("routes a progress event to the asking socket and nobody else", () => {
      route("req-A", "socket-A");
      route("req-B", "socket-B");

      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 1));

      expect(emitFor("socket-A")).toHaveBeenCalledWith(
        PortalSystemEvents.NOUS_CHAT_PROGRESS,
        { payload: progress("req-A", 1) },
      );
      expect(emitFor("socket-B")).not.toHaveBeenCalled();
      expect(broadcastEmit).not.toHaveBeenCalled();
    });

    it("keeps the routing entry alive across many progress events", () => {
      route("req-A", "socket-A");

      for (let step = 1; step <= 5; step++) {
        emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", step));
      }

      expect((service as any).pendingRequests.has("req-A")).toBe(true);
      expect(emitFor("socket-A")).toHaveBeenCalledTimes(5);
    });

    it("still delivers the final answer to one socket after progress", () => {
      route("req-A", "socket-A");
      route("req-B", "socket-B");

      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 1));
      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 2));
      emitFromNous(NOUSEvents.CHAT_RESPONSE, {
        response: "A car is a physical object.",
        requestId: "req-A",
      });

      expect(emitFor("socket-A")).toHaveBeenCalledWith(
        PortalSystemEvents.NOUS_CHAT_RESPONSE,
        {
          payload: {
            response: "A car is a physical object.",
            requestId: "req-A",
          },
        },
      );
      expect(emitFor("socket-B")).not.toHaveBeenCalled();
      expect(broadcastEmit).not.toHaveBeenCalled();
    });

    it("releases the routing entry only on the terminal event", () => {
      route("req-A", "socket-A");

      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 1));
      expect((service as any).pendingRequests.has("req-A")).toBe(true);

      emitFromNous(NOUSEvents.CHAT_RESPONSE, {
        response: "done",
        requestId: "req-A",
      });
      expect((service as any).pendingRequests.has("req-A")).toBe(false);
    });

    it("drops an unroutable progress event without a warning", () => {
      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-unknown", 1));

      expectNobodyReached();
      expect(warn).not.toHaveBeenCalled();
    });

    it("routes interleaved progress from two turns to their own sockets", () => {
      route("req-A", "socket-A");
      route("req-B", "socket-B");

      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 1));
      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-B", 1));
      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 2));

      expect(emitFor("socket-A")).toHaveBeenCalledTimes(2);
      expect(emitFor("socket-B")).toHaveBeenCalledTimes(1);
    });
  });
});
