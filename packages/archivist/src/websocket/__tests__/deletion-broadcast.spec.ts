import { ConceptEvents, FactEvents } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";

/**
 * #1050: the gateway broadcasts what the services announce. The WS handlers
 * no longer broadcast deletions themselves, so every deleting caller (methods,
 * unrelate, collection teardown) reaches the sockets the same way.
 */
describe("ArchivistGateway deletion broadcast (#1050)", () => {
  let bus: DeletionEventBus;
  let server: { emit: jest.Mock };

  beforeEach(() => {
    bus = new DeletionEventBus();
    server = { emit: jest.fn() };
    const gateway = new ArchivistGateway(
      ...(Array(13).fill({}) as [
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
        any,
      ]),
      bus,
      new ThingChangeBus(),
      {} as any,
      {} as any, // StatsHandlers (#1043)
      {} as any, // ReconcileHandlers (#1397)
      {} as any, // LibraryHandlers (#1340)
    );
    (gateway as any).onGatewayInit(server);
  });

  const row = {
    fact_uid: 10,
    lh_object_uid: 1,
    rel_type_uid: 1146,
    rh_object_uid: 2,
  };

  it("broadcasts deleted facts on FactEvents.DELETED", () => {
    bus.factsDeleted([row]);

    expect(server.emit).toHaveBeenCalledTimes(1);
    expect(server.emit).toHaveBeenCalledWith(FactEvents.DELETED, {
      fact_uids: [10],
      deletedFacts: [row],
    });
  });

  it("broadcasts deleted entities on ConceptEvents.DELETED", () => {
    bus.entitiesDeleted([1], [row]);

    expect(server.emit).toHaveBeenCalledTimes(1);
    expect(server.emit).toHaveBeenCalledWith(ConceptEvents.DELETED, {
      uids: [1],
      deletedFacts: [row],
    });
  });
});
