import {
  CollectionUpdatedEventSchema,
  EntityEvents,
  EntityRenamedEventSchema,
  FactEvents,
  FactsResyncedEventSchema,
  FactUpdatedEventSchema,
} from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { ThingChangeBus } from "../../events/thing-change-bus.service";

/**
 * #1377: the gateway broadcasts the committed rewrites of existing facts the
 * services announce (edits, renames, collection updates), whoever made them,
 * so Aperture can update the copies its environments hold. UID columns go out
 * as text, as they are stored (#30); each payload is also read with its
 * contract schema, which refuses a UID sent as a number.
 */
describe("ArchivistGateway change broadcast (#1377)", () => {
  let changes: ThingChangeBus;
  let server: { emit: jest.Mock };

  beforeEach(() => {
    changes = new ThingChangeBus();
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
      new DeletionEventBus(),
      changes,
      {} as any,
      {} as any, // StatsHandlers (#1043)
      {} as any, // ReconcileHandlers (#1397)
      {} as any, // LibraryHandlers (#1340)
    );
    (gateway as any).onGatewayInit(server);
  });

  // As a pg row hands it back: UID columns are text.
  const rawRow = {
    fact_uid: "2000000001",
    lh_object_uid: "1900983559",
    lh_object_name: "Richard Jones",
    rel_type_uid: "1225",
    rh_object_uid: "990010",
    collection_uid: "1000006985",
    uom_uid: null,
    sequence: 0,
  };
  const row = {
    fact_uid: "2000000001",
    lh_object_uid: "1900983559",
    lh_object_name: "Richard Jones",
    rel_type_uid: "1225",
    rh_object_uid: "990010",
    collection_uid: "1000006985",
    uom_uid: null,
    sequence: 0,
  };

  it("broadcasts a fact edit on FactEvents.UPDATED, as the fact now reads", () => {
    changes.factChanged({ ...rawRow, lh_object_name: "Dick Jones" }, rawRow);

    expect(server.emit.mock.calls).toEqual([
      [FactEvents.UPDATED, { fact: row }],
    ]);
    expect(
      FactUpdatedEventSchema.parse(server.emit.mock.calls[0][1]).fact,
    ).toEqual(row);
  });

  it("broadcasts a fact whose value is a # number, its UID as written (#30)", () => {
    const valued = {
      ...rawRow,
      rel_type_uid: "5025",
      rh_object_uid: "#34E-1",
      uom_uid: "570423",
    };
    changes.factChanged(rawRow, valued);

    const [event, payload] = server.emit.mock.calls[0];
    expect(event).toBe(FactEvents.UPDATED);
    expect(FactUpdatedEventSchema.parse(payload).fact).toEqual(valued);
  });

  it("broadcasts a rename on EntityEvents.RENAMED with its changes", () => {
    const changed = [
      { fact_uid: "2000000001", set: { lh_object_name: "Richard Jones" } },
    ];
    changes.entityRenamed("1900983559", "Richard Jones", changed);

    expect(server.emit.mock.calls).toEqual([
      [
        EntityEvents.RENAMED,
        {
          entity_uid: "1900983559",
          new_name: "Richard Jones",
          changes: changed,
        },
      ],
    ]);
    expect(
      EntityRenamedEventSchema.parse(server.emit.mock.calls[0][1]),
    ).toEqual({
      entity_uid: "1900983559",
      new_name: "Richard Jones",
      changes: changed,
    });
  });

  it("broadcasts a collection update on EntityEvents.COLLECTION_UPDATED", () => {
    changes.collectionUpdated("1000006985", "Field notes", [rawRow]);

    expect(server.emit.mock.calls).toEqual([
      [
        EntityEvents.COLLECTION_UPDATED,
        {
          collection_uid: "1000006985",
          collection_name: "Field notes",
          facts: [row],
        },
      ],
    ]);
    expect(
      CollectionUpdatedEventSchema.parse(server.emit.mock.calls[0][1]),
    ).toMatchObject({ collection_uid: "1000006985", facts: [row] });
  });

  it("broadcasts facts announced after direct SQL on FactEvents.RESYNCED (#951)", () => {
    changes.factsResynced([rawRow], ["2000000002"]);

    expect(server.emit.mock.calls).toEqual([
      [FactEvents.RESYNCED, { facts: [row], missing: ["2000000002"] }],
    ]);
    expect(
      FactsResyncedEventSchema.parse(server.emit.mock.calls[0][1]),
    ).toEqual({ facts: [row], missing: ["2000000002"] });
  });

  it("broadcasts no resync that names nothing", () => {
    changes.factsResynced([], []);

    expect(server.emit).not.toHaveBeenCalled();
  });

  it("broadcasts nothing for new facts or a new collection (no copy holds them)", () => {
    changes.factsCreated([rawRow]);
    changes.thingChanged("1000006985");

    expect(server.emit).not.toHaveBeenCalled();
  });
});
