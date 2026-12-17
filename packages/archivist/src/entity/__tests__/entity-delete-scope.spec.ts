import {
  DELETE_DENIED_MESSAGE,
  DeleteScope,
} from "@relica/websocket-contracts";
import { EntityService } from "../entity.service";
import { EntityHandlers } from "../../websocket/handlers/entity.handlers";
import {
  allFactsInvolvingEntity,
  deleteEntityQuery,
} from "../../graph/queries.pg";
import { groundingQuery, staysDefinedQuery } from "../../fact/grounding";
import { DeletionEventBus } from "../../events/deletion-event-bus.service";
import {
  deleteFactsByUidQuery,
  factsMentioningAnyQuery,
} from "../time-cascade";
import { Uid } from "@relica/types";

/**
 * #1045: an entity delete removes every fact touching the entity, so the
 * caller must be allowed to delete all of them. The check runs before any
 * mutation, over an unscoped enumeration that includes 1146 facts and
 * hidden collections, and denies with one generic message.
 */
const OWN = "500";
const PUBLIC = "600";
const HIDDEN = "700";

const userScope: DeleteScope = {
  visibleCollections: [OWN, PUBLIC],
  writableCollections: [OWN],
  isAdmin: false,
};
const adminScope: DeleteScope = { ...userScope, isAdmin: true };

const fact = (fact_uid: Uid, rel_type_uid: Uid, collection_uid: any) => ({
  fact_uid,
  lh_object_uid: "42",
  rel_type_uid,
  rh_object_uid: "730044",
  collection_uid,
});

describe("EntityService entity deletes — caller scope (#1045)", () => {
  let service: EntityService;
  let graphService: {
    execQuery: jest.Mock;
    execWriteQuery: jest.Mock;
    runCommitted: jest.Mock;
  };
  let factsByEntity: Record<Uid, any[]>;

  const entityDeletes = () =>
    graphService.execWriteQuery.mock.calls.filter(
      ([sql]) => sql === deleteEntityQuery,
    );

  beforeEach(() => {
    factsByEntity = {};
    graphService = {
      execQuery: jest.fn(async (sql, [uid, scope]) => {
        // What the delete would leave undefined (#810): nothing here.
        if (sql === staysDefinedQuery)
          return [{ defined: true, mentioned: true }];
        // What it would cut off from the root (#1073): nothing either.
        if (sql === groundingQuery)
          return uid.map((thing: number) => ({
            uid: thing,
            exists: true,
            lineage: true,
            grounded: true,
          }));
        expect(sql).toBe(allFactsInvolvingEntity);
        expect(scope).toBeNull(); // enumeration must be unscoped
        return factsByEntity[uid] ?? [];
      }),
      execWriteQuery: jest.fn().mockResolvedValue([]),
      runCommitted: jest.fn((fn) => fn()),
    };
    // No defining relations, so the #810 check finds nothing to look up.
    const cacheService = {
      reconcile: jest.fn(),
      allDescendantsOf: jest.fn(async () => []),
    };
    service = new EntityService(
      graphService as any,
      cacheService as any,
      {} as any,
    );
  });

  it("deletes an entity whose facts are all in the caller’s collection", async () => {
    factsByEntity["42"] = [fact("1", "1225", OWN), fact("2", "5935", OWN)];

    await expect(service.deleteEntity("42", userScope)).resolves.toMatchObject({
      result: "success",
    });
    expect(entityDeletes()).toHaveLength(1);
  });

  it("denies when any fact sits in an unseen collection, deleting nothing", async () => {
    factsByEntity["42"] = [fact("1", "1225", OWN), fact("2", "5935", HIDDEN)];

    await expect(service.deleteEntity("42", userScope)).rejects.toThrow(
      DELETE_DENIED_MESSAGE,
    );
    expect(graphService.execWriteQuery).not.toHaveBeenCalled();
  });

  it("gives the same denial for an unseen fact and a visible unwritable one", async () => {
    factsByEntity["42"] = [fact("1", "1225", HIDDEN)];
    factsByEntity["43"] = [fact("2", "1225", PUBLIC)];

    const unseen = await service.deleteEntity("42", userScope).catch((e) => e);
    const unwritable = await service
      .deleteEntity("43", userScope)
      .catch((e) => e);

    expect(unseen.message).toBe(DELETE_DENIED_MESSAGE);
    expect(unwritable.message).toBe(DELETE_DENIED_MESSAGE);
  });

  it("counts specialization (1146) facts, which getAllRelatedFacts skips", async () => {
    factsByEntity["42"] = [fact("1", "1146", PUBLIC)];

    await expect(service.deleteEntity("42", userScope)).rejects.toThrow(
      DELETE_DENIED_MESSAGE,
    );
  });

  it("keeps global facts admin-only", async () => {
    factsByEntity["42"] = [fact("1", "1225", null)];

    await expect(service.deleteEntity("42", userScope)).rejects.toThrow(
      DELETE_DENIED_MESSAGE,
    );
    await expect(service.deleteEntity("42", adminScope)).resolves.toBeDefined();
  });

  it("lets an admin delete across visible collections but not unseen ones", async () => {
    factsByEntity["42"] = [fact("1", "1225", OWN), fact("2", "1146", PUBLIC)];
    factsByEntity["43"] = [fact("3", "1225", HIDDEN)];

    await expect(service.deleteEntity("42", adminScope)).resolves.toBeDefined();
    await expect(service.deleteEntity("43", adminScope)).rejects.toThrow(
      DELETE_DENIED_MESSAGE,
    );
  });

  it("skips the check for internal (null) callers", async () => {
    factsByEntity["42"] = [fact("1", "1225", HIDDEN)];

    await expect(service.deleteEntity("42", null)).resolves.toBeDefined();
    // Only what it would leave undefined (#810) is looked at: once.
    expect(graphService.execQuery).toHaveBeenCalledTimes(1);
  });

  it("batch: one denied entity leaves the whole batch untouched", async () => {
    factsByEntity["41"] = [fact("1", "1225", OWN)];
    factsByEntity["42"] = [fact("2", "1225", PUBLIC)];
    factsByEntity["43"] = [fact("3", "1225", OWN)];

    await expect(
      service.deleteEntities(["41", "42", "43"], userScope),
    ).rejects.toThrow(DELETE_DENIED_MESSAGE);
    expect(graphService.execWriteQuery).not.toHaveBeenCalled();
  });

  it("batch: deletes every entity when all are allowed", async () => {
    factsByEntity["41"] = [fact("1", "1225", OWN)];
    factsByEntity["43"] = [fact("3", "1225", OWN)];

    await service.deleteEntities(["41", "43"], userScope);
    expect(entityDeletes()).toHaveLength(2);
  });
});

describe("EntityService.deleteEntity (#1044, #1047, #1050)", () => {
  const rows = [
    { ...fact("1", "1225", OWN) },
    { ...fact("2", "1146", OWN) }, // the entity's own parent
    { ...fact("3", "1146", OWN), lh_object_uid: "77", rh_object_uid: "42" }, // a child
  ];
  let log: string[];
  let graphService: {
    execQuery: jest.Mock;
    execWriteQuery: jest.Mock;
    runCommitted: jest.Mock;
  };
  let reconcile: jest.Mock;
  let service: EntityService;

  beforeEach(() => {
    log = [];
    graphService = {
      execQuery: jest.fn(async () => []),
      execWriteQuery: jest.fn(async (sql, params) => {
        log.push(sql === deleteEntityQuery ? `DELETE ${params[0]}` : sql);
        return rows;
      }),
      runCommitted: jest.fn(async (fn) => {
        log.push("BEGIN");
        const result = await fn();
        log.push("COMMIT");
        return result;
      }),
    };
    reconcile = jest.fn(async (uids) => {
      log.push(`reconcile ${uids}`);
    });
    const bus = new DeletionEventBus();
    bus.onEntitiesDeleted((event) =>
      log.push(
        `entities ${event.uids}: facts ${event.deletedFacts.map((f) => f.fact_uid)}`,
      ),
    );
    bus.onFactsDeleted(() => log.push("facts"));
    service = new EntityService(
      graphService as any,
      { reconcile, allDescendantsOf: jest.fn(async () => []) } as any,
      {} as any,
      bus,
    );
  });

  it("deletes every fact in one statement, reconciles the entity and its subtypes, then announces it", async () => {
    const result = await service.deleteEntity("42", null);

    expect(log).toEqual([
      "BEGIN",
      "DELETE 42",
      "COMMIT",
      "reconcile 42,42,77",
      "entities 42: facts 1,2,3",
    ]);
    expect(result).toEqual({
      result: "success",
      uid: "42",
      deletedFacts: rows,
    });
  });

  it("leaves the caches alone and announces nothing when the delete fails", async () => {
    graphService.execWriteQuery.mockRejectedValue(new Error("boom"));

    await expect(service.deleteEntity("42", null)).rejects.toThrow("boom");
    expect(reconcile).not.toHaveBeenCalled();
    expect(log).toEqual(["BEGIN"]);
  });

  it("announces nothing when the caller may not delete the entity", async () => {
    graphService.execQuery.mockResolvedValue([fact("1", "1225", PUBLIC)]);

    await expect(service.deleteEntity("42", userScope)).rejects.toThrow(
      DELETE_DENIED_MESSAGE,
    );
    expect(log).toEqual(["BEGIN"]);
  });

  it("announces nothing for an entity with no facts", async () => {
    graphService.execWriteQuery.mockResolvedValue([]);

    await service.deleteEntity("42", null);

    expect(log).toEqual(["BEGIN", "COMMIT", "reconcile 42"]);
  });
});

describe("EntityService.deleteEntity takes the thing's period along (#1392)", () => {
  const MEETING = "42";
  const PERIOD = "90";
  const row = (fact_uid: Uid, lh: Uid, rel: Uid, rh: Uid) => ({
    fact_uid,
    lh_object_uid: lh,
    rel_type_uid: rel,
    rh_object_uid: rh,
    collection_uid: OWN,
  });
  const meetingFacts = [
    row("1", MEETING, "1225", "193671"),
    row("2", MEETING, "4872", PERIOD),
  ];
  const periodFacts = [row("3", PERIOD, "1225", "2064")];
  let log: string[];
  let service: EntityService;

  beforeEach(() => {
    log = [];
    const graphService = {
      execQuery: jest.fn(async (sql, [uids]) => {
        if (sql === allFactsInvolvingEntity) return meetingFacts;
        if (sql === factsMentioningAnyQuery) {
          expect(uids).toEqual([PERIOD]);
          return [...periodFacts, meetingFacts[1]];
        }
        return [];
      }),
      execWriteQuery: jest.fn(async (sql, [arg]) => {
        if (sql === deleteEntityQuery) {
          log.push(`DELETE ${arg}`);
          return meetingFacts;
        }
        expect(sql).toBe(deleteFactsByUidQuery);
        log.push(`DELETE FACTS ${arg}`);
        return periodFacts;
      }),
      runCommitted: jest.fn(async (fn) => {
        log.push("BEGIN");
        const result = await fn();
        log.push("COMMIT");
        return result;
      }),
    };
    const bus = new DeletionEventBus();
    bus.onEntitiesDeleted((event) =>
      log.push(
        `entities ${event.uids}: facts ${event.deletedFacts.map((f) => f.fact_uid)}`,
      ),
    );
    service = new EntityService(
      graphService as any,
      {
        reconcile: jest.fn(async (uids) => log.push(`reconcile ${uids}`)),
        allDescendantsOf: jest.fn(async (uid) =>
          uid === "4800" ? ["4872"] : [],
        ),
      } as any,
      {} as any,
      bus,
    );
  });

  it("deletes the period's facts in the same transaction and announces both", async () => {
    const result = await service.deleteEntity(MEETING, userScope);

    expect(log).toEqual([
      "BEGIN",
      `DELETE ${MEETING}`,
      "DELETE FACTS 3",
      "COMMIT",
      `reconcile ${MEETING},${PERIOD}`,
      `entities ${MEETING},${PERIOD}: facts 1,2,3`,
    ]);
    expect(result.deletedFacts.map((f) => f.fact_uid)).toEqual(["1", "2", "3"]);
  });
});

describe("EntityHandlers delete — failures propagate (#1045)", () => {
  let handlers: EntityHandlers;
  let entityService: { deleteEntity: jest.Mock; deleteEntities: jest.Mock };

  beforeEach(() => {
    entityService = {
      deleteEntity: jest.fn(),
      deleteEntities: jest.fn(),
    };
    handlers = new EntityHandlers(
      {} as any,
      {} as any,
      {} as any,
      entityService as any,
    );
  });

  it("rejects a payload without deleteScope before touching the service", async () => {
    await expect(
      handlers.handleEntityDelete({ uid: "42" } as any, {} as any),
    ).rejects.toThrow("deleteScope is required");
    expect(entityService.deleteEntity).not.toHaveBeenCalled();
  });

  it("passes the scope through and reports success", async () => {
    entityService.deleteEntity.mockResolvedValue({ result: "success" });

    const response = await handlers.handleEntityDelete(
      { uid: "42", deleteScope: userScope },
      {} as any,
    );

    expect(entityService.deleteEntity).toHaveBeenCalledWith("42", userScope);
    expect(response.data).toEqual({ uid: "42", success: true });
  });

  it("throws a denial instead of reporting success", async () => {
    entityService.deleteEntity.mockRejectedValue(
      new Error(DELETE_DENIED_MESSAGE),
    );

    await expect(
      handlers.handleEntityDelete(
        { uid: "42", deleteScope: userScope },
        {} as any,
      ),
    ).rejects.toThrow(DELETE_DENIED_MESSAGE);
  });

  it("batch: throws a denial", async () => {
    entityService.deleteEntities.mockRejectedValue(
      new Error(DELETE_DENIED_MESSAGE),
    );

    await expect(
      handlers.handleEntitiesDelete(
        { uids: ["41", "42"], deleteScope: userScope },
        {} as any,
      ),
    ).rejects.toThrow(DELETE_DENIED_MESSAGE);
  });
});
