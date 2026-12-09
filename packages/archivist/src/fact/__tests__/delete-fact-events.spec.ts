import { FactService } from "../fact.service";
import { deleteFactQuery } from "../../graph/queries.pg";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import type { Uid } from "@relica/types";

/**
 * #1050: deleteFact announces the committed deletion, with the deleted row, so
 * Aperture evicts the fact from environments whoever deleted it (a user, a
 * method's `deprecate:`, unrelate, a batch). Nothing is announced when the
 * delete does not commit.
 */
describe("FactService.deleteFact deletion event (#1050)", () => {
  let log: string[];
  let client: { query: jest.Mock; release: jest.Mock };
  let bus: DeletionEventBus;

  const fact = {
    fact_uid: "9",
    lh_object_uid: "101",
    rel_type_uid: "5138",
    rh_object_uid: "202",
    collection_uid: "500",
  };
  const scope = (writable: Uid[], visible: Uid[] = ["500"]) => ({
    visibleCollections: visible,
    writableCollections: writable,
    isAdmin: false,
  });

  const serviceFor = (row: any) =>
    new FactService(
      { getClient: jest.fn().mockResolvedValue(client) } as any,
      { _getFactInternal: jest.fn().mockResolvedValue(row) } as any,
      {
        reconcile: jest.fn(async () => log.push("reconcile")),
        allDescendantsOf: jest.fn(async () => []),
      } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      bus,
    );

  beforeEach(() => {
    log = [];
    client = {
      query: jest.fn(async (sql: string) => {
        log.push(sql === deleteFactQuery ? "DELETE" : sql);
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    bus = new DeletionEventBus();
    bus.onFactsDeleted((event) => log.push(`event ${event.fact_uids}`));
  });

  it("announces the deleted row after COMMIT", async () => {
    const events: any[] = [];
    bus.onFactsDeleted((event) => events.push(event));

    await serviceFor(fact).deleteFact("9", scope(["500"]));

    expect(log).toEqual(["BEGIN", "DELETE", "COMMIT", "reconcile", "event 9"]);
    expect(events).toEqual([
      {
        fact_uids: ["9"],
        deletedFacts: [
          {
            ...fact,
            lh_object_uid: "101",
          },
        ],
      },
    ]);
  });

  it("announces nothing when the delete rolls back", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql === deleteFactQuery) throw new Error("boom");
      log.push(sql);
      return { rows: [] };
    });

    await expect(serviceFor(fact).deleteFact("9", null)).rejects.toThrow(
      "boom",
    );
    expect(log).not.toContainEqual(expect.stringMatching(/^event/));
  });

  it("announces nothing for a missing fact", async () => {
    expect(await serviceFor(null).deleteFact("9", null)).toBe(false);
    expect(log).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("announces nothing for a fact the caller cannot see", async () => {
    expect(await serviceFor(fact).deleteFact("9", scope([], ["600"]))).toBe(
      false,
    );
    expect(log).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("announces nothing when the caller may not delete the fact", async () => {
    await expect(serviceFor(fact).deleteFact("9", scope([]))).rejects.toThrow();
    expect(log).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("announces each fact of a batch as it commits", async () => {
    const events: any[] = [];
    bus.onFactsDeleted((event) => events.push(event.fact_uids));

    await serviceFor(fact).deleteFacts(["9", "9"], scope(["500"]));

    expect(events).toEqual([["9"], ["9"]]);
  });
});
