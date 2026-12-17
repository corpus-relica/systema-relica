import {
  EntitiesDeletedEventSchema,
  EntityEvents,
  FactEvents,
  FactsDeletedEventSchema,
} from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";

/**
 * #1050: the gateway broadcasts what the services announce. The WS handlers
 * no longer broadcast deletions themselves, so every deleting caller (methods,
 * unrelate, collection teardown) reaches the sockets the same way. UIDs go
 * out as text (#30); each payload is also read with its contract schema,
 * which refuses a UID sent as a number.
 */
describe("ArchivistGateway deletion broadcast (#1050)", () => {
  let bus: DeletionEventBus;
  let server: { emit: jest.Mock };

  beforeEach(() => {
    bus = new DeletionEventBus();
    server = { emit: jest.fn() };
    const gateway = new ArchivistGateway(
      ...(Array(12).fill({}) as [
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
    fact_uid: "10",
    lh_object_uid: "1",
    rel_type_uid: "1146",
    rh_object_uid: "2",
  };

  it("broadcasts deleted facts on FactEvents.DELETED", () => {
    bus.factsDeleted([row]);

    expect(server.emit).toHaveBeenCalledTimes(1);
    expect(server.emit).toHaveBeenCalledWith(FactEvents.DELETED, {
      fact_uids: ["10"],
      deletedFacts: [row],
    });
    expect(FactsDeletedEventSchema.parse(server.emit.mock.calls[0][1])).toEqual(
      { fact_uids: ["10"], deletedFacts: [row] },
    );
  });

  it("broadcasts a deleted fact whose value is a # number (#30)", () => {
    const valued = {
      fact_uid: "2000000010",
      lh_object_uid: "1000000005",
      rel_type_uid: "5025",
      rh_object_uid: "#34E-1",
    };
    bus.factsDeleted([valued]);

    expect(FactsDeletedEventSchema.parse(server.emit.mock.calls[0][1])).toEqual(
      { fact_uids: ["2000000010"], deletedFacts: [valued] },
    );
  });

  it("broadcasts deleted entities on EntityEvents.DELETED", () => {
    bus.entitiesDeleted(["1"], [row]);

    expect(server.emit).toHaveBeenCalledTimes(1);
    expect(server.emit).toHaveBeenCalledWith(EntityEvents.DELETED, {
      uids: ["1"],
      deletedFacts: [row],
    });
    expect(
      EntitiesDeletedEventSchema.parse(server.emit.mock.calls[0][1]),
    ).toEqual({ uids: ["1"], deletedFacts: [row] });
  });
});
