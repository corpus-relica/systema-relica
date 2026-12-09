import {
  DELETE_DENIED_MESSAGE,
  DeleteScope,
} from "@relica/websocket-contracts";
import { EntityRetrievalService } from "../entity-retrieval.service";
import { EntityHandlers } from "../../websocket/handlers/entity.handlers";
import { Uid } from "@relica/types";

/**
 * #1061: collection delete applies the #1045 rules here, at the data. The
 * scope only describes the caller:
 * - a non-admin can delete no collection they don't own (refused before any
 *   lookup; owners are covered by owned-collections.e2e, #1288);
 * - an admin may delete a collection they can see, except their own default;
 * - the collection's classification and membership facts, which can sit in
 *   other collections or be global, must be deletable by the caller too;
 * - an admin may learn that a collection does not exist.
 */
const OWN_DEFAULT = "500";
const PUBLIC = "600";
const HIDDEN = "700";

const userScope: DeleteScope = {
  visibleCollections: [OWN_DEFAULT, PUBLIC],
  writableCollections: [OWN_DEFAULT],
  isAdmin: false,
};
const adminScope: DeleteScope = { ...userScope, isAdmin: true };
/** How Shutter describes itself when it tears down an account's collection. */
const teardownScope = (uid: Uid): DeleteScope => ({
  visibleCollections: [uid],
  writableCollections: [],
  isAdmin: true,
});

describe("EntityRetrievalService.deleteCollection — caller scope (#1061)", () => {
  let client: { query: jest.Mock; release: jest.Mock };
  let getClient: jest.Mock;
  let service: EntityRetrievalService;
  let classification: any[];
  let membership: any[];

  const statements = () => client.query.mock.calls.map(([sql]) => sql);
  const deletes = () =>
    statements().filter((sql: string) => /^\s*DELETE/.test(sql));

  beforeEach(() => {
    classification = [{ fact_uid: "1", name: "c", collection_uid: PUBLIC }];
    membership = [];
    client = {
      query: jest.fn(async (sql: string) => {
        if (/^\s*SELECT fact_uid, lh_object_name/.test(sql))
          return { rows: classification };
        if (/^\s*SELECT fact_uid, collection_uid/.test(sql))
          return { rows: membership };
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    getClient = jest.fn().mockResolvedValue(client);
    service = new EntityRetrievalService(
      { reconcile: jest.fn() } as any,
      // No facts elsewhere use things defined in the collection (#1288)
      { getClient, execQuery: jest.fn().mockResolvedValue([]) } as any,
      {} as any,
    );
  });

  it("refuses a non-admin before any lookup, even for a public collection", async () => {
    const result = await service.deleteCollection(PUBLIC, userScope);

    expect(result).toEqual({ success: false, error: DELETE_DENIED_MESSAGE });
    expect(getClient).not.toHaveBeenCalled();
  });

  it("refuses a non-admin their own default collection", async () => {
    const result = await service.deleteCollection(OWN_DEFAULT, userScope);

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(getClient).not.toHaveBeenCalled();
  });

  it("refuses an admin a collection they cannot see", async () => {
    const result = await service.deleteCollection(HIDDEN, adminScope);

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(getClient).not.toHaveBeenCalled();
  });

  it("refuses an admin their own default collection", async () => {
    const result = await service.deleteCollection(OWN_DEFAULT, adminScope);

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(getClient).not.toHaveBeenCalled();
  });

  it("keeps the system-collection refusal for everyone", async () => {
    const result = await service.deleteCollection("1049", adminScope);

    expect(result.success).toBe(false);
    expect(result.error).toMatch(/system collections/);
    expect(getClient).not.toHaveBeenCalled();
  });

  it("lets an admin delete a visible collection and its facts", async () => {
    membership = [{ fact_uid: "2", collection_uid: null }]; // global: admin ok

    const result = await service.deleteCollection(PUBLIC, adminScope);

    expect(result.success).toBe(true);
    expect(deletes()).toHaveLength(3);
    expect(statements()).toContain("COMMIT");
  });

  it("refuses when the classification sits in a collection the admin cannot see", async () => {
    classification = [{ fact_uid: "1", name: "c", collection_uid: HIDDEN }];

    const result = await service.deleteCollection(PUBLIC, adminScope);

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(deletes()).toEqual([]);
    expect(statements()).toContain("ROLLBACK");
  });

  it("refuses when a membership fact sits in a collection the admin cannot see", async () => {
    membership = [
      { fact_uid: "2", collection_uid: PUBLIC },
      { fact_uid: "3", collection_uid: HIDDEN },
    ];

    const result = await service.deleteCollection(PUBLIC, adminScope);

    expect(result.error).toBe(DELETE_DENIED_MESSAGE);
    expect(deletes()).toEqual([]);
  });

  it("lets account teardown remove a user's default collection", async () => {
    const DEFAULT = 1_000_003_753;
    classification = [{ fact_uid: "1", name: "c", collection_uid: DEFAULT }];

    const result = await service.deleteCollection(
      DEFAULT,
      teardownScope(DEFAULT),
    );

    expect(result.success).toBe(true);
    expect(deletes()).toHaveLength(3);
  });

  it("tells an admin a visible collection does not exist", async () => {
    classification = [];

    const result = await service.deleteCollection(PUBLIC, adminScope);

    expect(result.success).toBe(false);
    expect(result.error).toBe(`Collection not found for UID ${PUBLIC}`);
    expect(deletes()).toEqual([]);
  });

  it("an internal (null) caller skips the caller rules", async () => {
    classification = [{ fact_uid: "1", name: "c", collection_uid: HIDDEN }];

    const result = await service.deleteCollection(HIDDEN, null);

    expect(result.success).toBe(true);
  });
});

describe("EntityHandlers collection delete (#1061)", () => {
  let handlers: EntityHandlers;
  let entityRetrievalService: { deleteCollection: jest.Mock };

  beforeEach(() => {
    entityRetrievalService = { deleteCollection: jest.fn() };
    handlers = new EntityHandlers(
      {} as any,
      entityRetrievalService as any,
      {} as any,
      {} as any,
    );
  });

  it("rejects a payload without deleteScope before touching the service", async () => {
    await expect(
      handlers.handleEntityCollectionDelete({ uid: PUBLIC } as any, {} as any),
    ).rejects.toThrow("deleteScope is required");
    expect(entityRetrievalService.deleteCollection).not.toHaveBeenCalled();
  });

  it("passes the scope through and reports success", async () => {
    entityRetrievalService.deleteCollection.mockResolvedValue({
      success: true,
      deletedCollection: { uid: PUBLIC, name: "c" },
      affectedFacts: { count: 2, action: "deleted" },
    });

    const response = await handlers.handleEntityCollectionDelete(
      { uid: PUBLIC, deleteScope: adminScope },
      {} as any,
    );

    expect(entityRetrievalService.deleteCollection).toHaveBeenCalledWith(
      PUBLIC,
      adminScope,
    );
    expect(response.success).toBe(true);
  });

  it("throws a denial instead of reporting success", async () => {
    entityRetrievalService.deleteCollection.mockResolvedValue({
      success: false,
      error: DELETE_DENIED_MESSAGE,
    });

    await expect(
      handlers.handleEntityCollectionDelete(
        { uid: PUBLIC, deleteScope: userScope },
        {} as any,
      ),
    ).rejects.toThrow(DELETE_DENIED_MESSAGE);
  });
});
