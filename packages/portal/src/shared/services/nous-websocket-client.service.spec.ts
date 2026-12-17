import { NOUSEvents, PortalSystemEvents } from "@relica/websocket-contracts";
import { NousWebSocketClientService } from "./nous-websocket-client.service";

/**
 * The cross-user disclosure guard for #987.
 *
 * Portal<->NOUS is a single socket shared by every user, so before this change
 * every NOUS reply went out with `server.emit(...)` — a broadcast to all
 * connected clients. Harmless while NOUS read nothing; a disclosure the moment
 * it answers with collection-scoped graph data.
 *
 * These tests are the standing proof that a reply reaches one socket. The
 * two-browser test in the scratchpad proves it once, by hand; this proves it
 * on every run.
 */
describe("NousWebSocketClientService", () => {
  let service: NousWebSocketClientService;
  let nousClient: { on: jest.Mock; processChatInput: jest.Mock };
  let handlers: Map<string, (payload: any) => void>;

  // A socket.io server double: `emit` is the broadcast path, `to(id).emit` the
  // targeted one. Keeping them separate is the whole point of the test.
  let broadcastEmit: jest.Mock;
  let targetedEmits: Map<string, jest.Mock>;
  let server: { emit: jest.Mock; to: jest.Mock };

  const emitFor = (socketId: string): jest.Mock => {
    if (!targetedEmits.has(socketId)) {
      targetedEmits.set(socketId, jest.fn());
    }
    return targetedEmits.get(socketId)!;
  };

  /** Fire the handler the service registered for a NOUS event. */
  const emitFromNous = (event: string, data: any) => {
    const handler = handlers.get(event);
    if (!handler) throw new Error(`no handler registered for ${event}`);
    handler({ data });
  };

  beforeEach(async () => {
    handlers = new Map();
    targetedEmits = new Map();
    broadcastEmit = jest.fn();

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
    };

    service = new NousWebSocketClientService(nousClient as any);
    (service as any).logger.debug = jest.fn();
    (service as any).logger.warn = jest.fn();
    (service as any).logger.error = jest.fn();

    await service.onModuleInit();
    service.setPortalGateway({ server });
  });

  // -------------------------------------------------------------------------
  // Isolation — the reason this file exists
  // -------------------------------------------------------------------------

  it("routes a chat response to the asking socket and nobody else", () => {
    service.registerPendingRequest("req-A", "socket-A");
    service.registerPendingRequest("req-B", "socket-B");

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
    service.registerPendingRequest("req-A", "socket-A");
    service.registerPendingRequest("req-B", "socket-B");

    // Answered out of order — correlation must not depend on arrival order.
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
    service.registerPendingRequest("req-A", "socket-A");
    service.registerPendingRequest("req-B", "socket-B");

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
    service.registerPendingRequest("req-A", "socket-A");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "answer",
      requestId: "req-A",
    });
    // A duplicate emission finds no entry and falls back to broadcast rather
    // than re-delivering to the socket.
    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "answer",
      requestId: "req-A",
    });

    expect(emitFor("socket-A")).toHaveBeenCalledTimes(1);
  });

  // -------------------------------------------------------------------------
  // Fallback — pre-#987 NOUS builds emit no correlation
  // -------------------------------------------------------------------------

  it("broadcasts and warns when a reply carries no correlation", () => {
    emitFromNous(NOUSEvents.CHAT_RESPONSE, { response: "uncorrelated" });

    expect(broadcastEmit).toHaveBeenCalledWith(
      PortalSystemEvents.NOUS_CHAT_RESPONSE,
      { payload: { response: "uncorrelated" } },
    );
    expect((service as any).logger.warn).toHaveBeenCalled();
  });

  it("broadcasts and warns when the correlation is unknown", () => {
    service.registerPendingRequest("req-A", "socket-A");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "stale",
      requestId: "req-vanished",
    });

    expect(broadcastEmit).toHaveBeenCalled();
    expect(emitFor("socket-A")).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // Connection status stays a broadcast
  // -------------------------------------------------------------------------

  it("broadcasts connection status, unwrapped", () => {
    const handler = handlers.get(NOUSEvents.CONNECTION_STATUS)!;
    // This event arrives WITHOUT a `.data` wrapper, unlike the chat events —
    // forwarding `payload.data` used to send undefined.
    handler({ message: "connected", timestamp: 1 });

    expect(broadcastEmit).toHaveBeenCalledWith(
      PortalSystemEvents.NOUS_CONNECTION_STATUS,
      { payload: { message: "connected", timestamp: 1 } },
    );
  });

  it("no longer forwards the dead nous.ai/* events", () => {
    // NOUS has no emit site for either, and nothing in viewfinder subscribes.
    expect(handlers.has(NOUSEvents.AI_RESPONSE)).toBe(false);
    expect(handlers.has(NOUSEvents.AI_ERROR)).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Pending-entry lifecycle
  // -------------------------------------------------------------------------

  it("drops the routing entry when the send fails", async () => {
    service.registerPendingRequest("req-A", "socket-A");
    nousClient.processChatInput.mockRejectedValueOnce(new Error("nous down"));

    await expect(
      service.processChatInput({
        message: "hi",
        userId: "7",
        requestId: "req-A",
      }),
    ).rejects.toThrow("nous down");

    emitFromNous(NOUSEvents.CHAT_RESPONSE, {
      response: "late",
      requestId: "req-A",
    });

    expect(emitFor("socket-A")).not.toHaveBeenCalled();
    expect(broadcastEmit).toHaveBeenCalled();
  });

  it("sweeps entries for requests that were never answered", () => {
    const realNow = Date.now;
    try {
      let now = 1_000_000;
      Date.now = () => now;

      service.registerPendingRequest("req-stale", "socket-A");

      // Past the TTL, then a later registration triggers the sweep.
      now += 5 * 60 * 1000 + 1;
      service.registerPendingRequest("req-fresh", "socket-B");

      expect((service as any).pendingRequests.has("req-stale")).toBe(false);
      expect((service as any).pendingRequests.has("req-fresh")).toBe(true);
    } finally {
      Date.now = realNow;
    }
  });

  // -------------------------------------------------------------------------
  // Progress events (#989) — routed, but NOT terminal
  // -------------------------------------------------------------------------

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
      service.registerPendingRequest("req-A", "socket-A");
      service.registerPendingRequest("req-B", "socket-B");

      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 1));

      expect(emitFor("socket-A")).toHaveBeenCalledWith(
        PortalSystemEvents.NOUS_CHAT_PROGRESS,
        { payload: progress("req-A", 1) },
      );
      expect(emitFor("socket-B")).not.toHaveBeenCalled();
      expect(broadcastEmit).not.toHaveBeenCalled();
    });

    it("keeps the routing entry alive across many progress events", () => {
      // THE bug this guards. Progress fires repeatedly before the single
      // terminal reply, so consuming the entry on the first step would leave
      // the final answer unroutable.
      service.registerPendingRequest("req-A", "socket-A");

      for (let step = 1; step <= 5; step++) {
        emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", step));
      }

      expect((service as any).pendingRequests.has("req-A")).toBe(true);
      expect(emitFor("socket-A")).toHaveBeenCalledTimes(5);
    });

    it("still delivers the final answer to one socket after progress", () => {
      // The end-to-end shape of a real turn, and the regression that matters:
      // had progress consumed the entry, this answer would broadcast to every
      // connected client — the exact #987 disclosure, via a path that looks
      // harmless.
      service.registerPendingRequest("req-A", "socket-A");
      service.registerPendingRequest("req-B", "socket-B");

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
      service.registerPendingRequest("req-A", "socket-A");

      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 1));
      expect((service as any).pendingRequests.has("req-A")).toBe(true);

      emitFromNous(NOUSEvents.CHAT_RESPONSE, {
        response: "done",
        requestId: "req-A",
      });
      expect((service as any).pendingRequests.has("req-A")).toBe(false);
    });

    it("drops an unroutable progress event instead of broadcasting it", () => {
      // Terminal events keep the loud broadcast fallback, because losing a
      // user's answer entirely is worse than over-delivering it. A progress
      // line is not worth that trade.
      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-unknown", 1));

      expect(broadcastEmit).not.toHaveBeenCalled();
    });

    it("routes interleaved progress from two turns to their own sockets", () => {
      service.registerPendingRequest("req-A", "socket-A");
      service.registerPendingRequest("req-B", "socket-B");

      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 1));
      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-B", 1));
      emitFromNous(NOUSEvents.CHAT_PROGRESS, progress("req-A", 2));

      expect(emitFor("socket-A")).toHaveBeenCalledTimes(2);
      expect(emitFor("socket-B")).toHaveBeenCalledTimes(1);
    });
  });
});
