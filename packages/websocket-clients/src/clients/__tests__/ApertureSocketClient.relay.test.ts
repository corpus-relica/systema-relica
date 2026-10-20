import { ApertureEvents } from "@relica/websocket-contracts";
import { ApertureSocketClient } from "../ApertureSocketClient";

/**
 * Portal forwards Aperture's environment events to the environment's room;
 * an event with no relay here never reaches it, with no error (see
 * NOUSSocketClient.test.ts, #989).
 */
describe("ApertureSocketClient event relay", () => {
  const relays = () => {
    const client = new ApertureSocketClient({ get: () => undefined } as any);
    const handlers = new Map<string, (payload: unknown) => void>();
    (client as any).socket = {
      on: (event: string, handler: (payload: unknown) => void) =>
        handlers.set(event, handler),
    };
    (client as any).setupServiceSpecificEventHandlers();
    return { client, handlers };
  };

  it("relays every Aperture event", () => {
    expect(new Set(relays().handlers.keys())).toEqual(
      new Set(Object.values(ApertureEvents)),
    );
  });

  it("forwards facts updated (#1377) to a handler registered with on()", () => {
    const { client, handlers } = relays();
    const received: unknown[] = [];
    client.on(ApertureEvents.UPDATED_FACTS, (payload: unknown) =>
      received.push(payload),
    );

    handlers.get(ApertureEvents.UPDATED_FACTS)!({ environmentId: "env-a" });

    expect(received).toEqual([{ environmentId: "env-a" }]);
  });
});
