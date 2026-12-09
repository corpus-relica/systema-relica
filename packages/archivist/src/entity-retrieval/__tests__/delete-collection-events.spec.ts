import { EntityRetrievalService } from "../entity-retrieval.service";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import { Uid } from "@relica/types";

/**
 * #1050: a collection teardown announces every fact it deleted, once, after
 * COMMIT: the collection's facts, its membership facts and its own
 * classification (1225). Since #1061 a teardown always deletes the facts.
 * Authorization is covered in delete-collection-scope.spec.ts; these run as
 * an internal (`null` scope) caller.
 */
describe("EntityRetrievalService.deleteCollection deletion event (#1050)", () => {
  const COLLECTION = 1_000_000_500;
  const row = (fact_uid: Uid, rel_type_uid: Uid) => ({
    fact_uid: String(fact_uid),
    lh_object_uid: String(COLLECTION),
    rel_type_uid: String(rel_type_uid),
    rh_object_uid: "4",
  });
  const classification = row("1", "1225");
  const collectionFacts = [row("2", "5138"), row("3", "1146")];
  const membership = [row("4", "1227")];

  let log: string[];
  let events: any[];
  let client: { query: jest.Mock; release: jest.Mock };
  let service: EntityRetrievalService;

  const respond = async (sql: string) => {
    if (/^\s*SELECT fact_uid, lh_object_name/.test(sql))
      return { rows: [{ fact_uid: "1", name: "c", collection_uid: null }] };
    if (/^\s*SELECT fact_uid, collection_uid/.test(sql))
      return { rows: membership };
    if (/DELETE FROM facts\s+WHERE collection_uid/.test(sql))
      return { rows: collectionFacts };
    if (/IN \(1227, 4730\)/.test(sql)) return { rows: membership };
    if (/rel_type_uid = 1225/.test(sql)) return { rows: [classification] };
    return { rows: [] };
  };

  beforeEach(() => {
    log = [];
    events = [];
    client = {
      query: jest.fn(async (sql: string) => {
        if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) log.push(sql);
        return respond(sql);
      }),
      release: jest.fn(),
    };
    const bus = new DeletionEventBus();
    bus.onFactsDeleted((event) => {
      log.push("event");
      events.push(event);
    });
    service = new EntityRetrievalService(
      { reconcile: jest.fn(async () => log.push("reconcile")) } as any,
      {
        getClient: jest.fn().mockResolvedValue(client),
        // The #1073 cut-off check finds nothing to judge here.
        execQuery: jest.fn(async () => []),
      } as any,
      {} as any,
      bus,
    );
  });

  it("announces the collection facts, memberships and classification in one event", async () => {
    const result = await service.deleteCollection(COLLECTION, null);

    expect(result.success).toBe(true);
    expect(result.affectedFacts).toEqual({ count: 2, action: "deleted" });

    expect(log).toEqual(["BEGIN", "COMMIT", "reconcile", "event"]);
    expect(events).toHaveLength(1);
    expect(events[0].fact_uids).toEqual([2, 3, 4, 1]);
    expect(events[0].deletedFacts[0]).toEqual({
      fact_uid: "2",
      lh_object_uid: COLLECTION,
      rel_type_uid: "5138",
      rh_object_uid: "4",
    });
  });

  it("announces nothing when the teardown rolls back", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) log.push(sql);
      if (/rel_type_uid = 1225\s+RETURNING/.test(sql)) throw new Error("boom");
      return respond(sql);
    });

    const result = await service.deleteCollection(COLLECTION, null);

    expect(result.success).toBe(false);
    expect(log).toEqual(["BEGIN", "ROLLBACK"]);
    expect(events).toEqual([]);
  });

  it("announces nothing for a collection that does not exist", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) log.push(sql);
      return { rows: [] };
    });

    const result = await service.deleteCollection(COLLECTION, null);

    expect(result.success).toBe(false);
    expect(events).toEqual([]);
  });
});
