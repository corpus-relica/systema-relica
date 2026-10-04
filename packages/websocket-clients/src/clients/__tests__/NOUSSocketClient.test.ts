import { NOUSEvents } from "@relica/websocket-contracts";
import { NOUSSocketClient } from "../NOUSSocketClient";

/**
 * The socket-event relay, and why it needs a guard.
 *
 * `on()` registers a handler against this client's own handler map. Nothing
 * connects that map to the socket except the explicit relays in
 * `setupServiceSpecificEventHandlers` — so a consumer that subscribes to an
 * event with no relay gets a handler that is **never called**. No error, no
 * warning, nothing on the socket, and the subscription looks perfectly
 * correct at the call site.
 *
 * That is exactly how #989's progress events failed: NOUS emitted them, Portal
 * subscribed to them, and they died silently in between because this file had
 * no line for CHAT_PROGRESS. Found only by a human noticing the UI was blank.
 */
describe("NOUSSocketClient event relay", () => {
  const subscribedEvents = (): string[] => {
    const client = new NOUSSocketClient({ get: () => undefined } as any);
    const events: string[] = [];

    (client as any).socket = {
      on: (event: string) => events.push(event),
    };
    (client as any).setupServiceSpecificEventHandlers();

    return events;
  };

  it("relays every NOUS event a consumer can subscribe to", () => {
    // An exact set, deliberately. A new NOUS event added to the contracts
    // without a relay here is silently undeliverable, so this fails on the
    // addition rather than in production.
    expect(new Set(subscribedEvents())).toEqual(
      new Set([
        NOUSEvents.CHAT_RESPONSE,
        NOUSEvents.CHAT_ERROR,
        NOUSEvents.CHAT_PROGRESS,
        NOUSEvents.SESSION_SUGGESTIONS,
        NOUSEvents.AI_RESPONSE,
        NOUSEvents.AI_ERROR,
        NOUSEvents.CONNECTION_STATUS,
      ]),
    );
  });

  it("relays chat progress specifically", () => {
    // Called out on its own because this is the one that was missing, and a
    // regression here reads as "the agent does nothing" rather than as a bug.
    expect(subscribedEvents()).toContain(NOUSEvents.CHAT_PROGRESS);
  });

  it("forwards a relayed event to a handler registered with on()", () => {
    // The end-to-end shape of the mechanism: socket -> relay -> handler map.
    const client = new NOUSSocketClient({ get: () => undefined } as any);
    const handlers = new Map<string, (payload: unknown) => void>();

    (client as any).socket = {
      on: (event: string, handler: (payload: unknown) => void) =>
        handlers.set(event, handler),
    };
    (client as any).setupServiceSpecificEventHandlers();

    const received: unknown[] = [];
    client.on(NOUSEvents.CHAT_PROGRESS, (payload: unknown) =>
      received.push(payload),
    );

    handlers.get(NOUSEvents.CHAT_PROGRESS)!({ data: { step: 1 } });

    expect(received).toEqual([{ data: { step: 1 } }]);
  });
});
