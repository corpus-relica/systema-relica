import { EntityEvents, FactEvents } from "@relica/websocket-contracts";
import { ArchivistSocketClient } from "../ArchivistSocketClient";

/**
 * `on()` registers a handler against this client's own handler map; only the
 * relays in `setupServiceSpecificEventHandlers` connect it to the socket, so
 * an Archivist event with no relay never reaches its subscriber, with no
 * error (see NOUSSocketClient.test.ts, #989). Aperture subscribes to the
 * deletion events (#1050), the change events (#1377) and the
 * resyncs after direct SQL (#951).
 */
describe("ArchivistSocketClient event relay", () => {
  const relays = () => {
    const client = new ArchivistSocketClient({ get: () => undefined } as any);
    const handlers = new Map<string, (payload: unknown) => void>();
    (client as any).socket = {
      on: (event: string, handler: (payload: unknown) => void) =>
        handlers.set(event, handler),
    };
    (client as any).setupServiceSpecificEventHandlers();
    return { client, handlers };
  };

  it("relays every Archivist event a consumer subscribes to", () => {
    // An exact set: an event added without a relay fails here, not in
    // production.
    expect(new Set(relays().handlers.keys())).toEqual(
      new Set([
        FactEvents.DELETED,
        "concept:deleted",
        "concepts:deleted",
        FactEvents.UPDATED,
        FactEvents.RESYNCED,
        EntityEvents.RENAMED,
        EntityEvents.COLLECTION_UPDATED,
      ]),
    );
  });

  it.each([
    FactEvents.UPDATED,
    FactEvents.RESYNCED,
    EntityEvents.RENAMED,
    EntityEvents.COLLECTION_UPDATED,
  ])("forwards %s to a handler registered with on()", (event) => {
    const { client, handlers } = relays();
    const received: unknown[] = [];
    client.on(event, (payload: unknown) => received.push(payload));

    handlers.get(event)!({ entity_uid: 1 });

    expect(received).toEqual([{ entity_uid: 1 }]);
  });
});
