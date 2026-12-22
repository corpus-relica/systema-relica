import {
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { FactService } from "../fact.service";
import { FactHandlers } from "../../websocket/handlers/fact.handlers";
import { PushService } from "../../pull/push.service";
import { Uid } from "@relica/types";

/**
 * #1051: every wire update carries the caller description, and push:persist
 * checks its updates like its creates, before anything is written. The rule
 * itself is in update-access.spec, FactService's use of it in
 * fact-upsert.spec.
 *
 * Own collection 500 is writable; public collection 600 is visible only.
 */
const OWN = "500";
const PUBLIC = "600";

const userScope: DeleteScope = {
  visibleCollections: [OWN, PUBLIC],
  writableCollections: [OWN],
  isAdmin: false,
};

describe("FactHandlers updates — caller scope on the wire (#1051)", () => {
  let factService: { upsertFact: jest.Mock; upsertFactsBatch: jest.Mock };
  let handlers: FactHandlers;

  beforeEach(() => {
    factService = {
      upsertFact: jest.fn().mockResolvedValue({ fact_uid: "111" }),
      upsertFactsBatch: jest
        .fn()
        .mockResolvedValue({ successful: [], failed: [] }),
    };
    handlers = new FactHandlers(factService as any, {} as any);
  });

  it("refuses fact:update, fact:upsert and fact:upsertBatch without a scope", async () => {
    await expect(
      handlers.handleFactUpdate({ fact_uid: "111", remarks: "x" }, {} as any),
    ).rejects.toThrow("callerScope is required");
    await expect(
      handlers.handleFactUpsert({ fact_uid: "111", remarks: "x" }, {} as any),
    ).rejects.toThrow("callerScope is required");
    await expect(
      handlers.handleFactUpsertBatch(
        { updates: [{ fact_uid: "111", remarks: "x" }] },
        {} as any,
      ),
    ).rejects.toThrow("callerScope is required");
    expect(factService.upsertFact).not.toHaveBeenCalled();
    expect(factService.upsertFactsBatch).not.toHaveBeenCalled();
  });

  it.each(["handleFactUpdate", "handleFactUpsert"] as const)(
    "%s passes the scope on, and not as a column",
    async (handler) => {
      const answer = await handlers[handler](
        { fact_uid: "111", remarks: "x", callerScope: userScope },
        {} as any,
      );

      expect(factService.upsertFact).toHaveBeenCalledWith(
        "111",
        { remarks: "x" },
        userScope,
      );
      expect(answer).toEqual({
        success: true,
        updatedFact: { fact_uid: "111" },
      });
    },
  );

  it("passes one scope for a whole batch", async () => {
    const updates = [{ fact_uid: "111", remarks: "x" }];
    await handlers.handleFactUpsertBatch(
      { updates, callerScope: userScope },
      {} as any,
    );

    expect(factService.upsertFactsBatch).toHaveBeenCalledWith(
      updates,
      userScope,
    );
  });
});

describe("push:persist updates — caller scope (#1051)", () => {
  const stored: Record<Uid, any> = {
    "2000000011": { fact_uid: "2000000011", collection_uid: OWN },
    "2000000012": { fact_uid: "2000000012", collection_uid: PUBLIC },
  };
  const draft = (fact_uid: Uid, collection_uid: Uid, isNew = false) => ({
    fact_uid,
    lh_object_uid: "1001",
    rel_type_uid: "5935",
    rh_object_uid: "1002",
    collection_uid,
    full_definition: "edited",
    isNew,
  });

  let factService: any;
  let push: PushService;

  beforeEach(() => {
    // The real pre-check over a stored-row lookup; the writes are mocks.
    factService = {
      gellishBaseService: {
        _getFactInternal: jest.fn(async (uid: Uid) => stored[uid]),
      },
      assertCreatesAllowed: FactService.prototype.assertCreatesAllowed,
      assertUpdatesAllowed: FactService.prototype.assertUpdatesAllowed,
      // Collection moves change no triple, so no grounding query runs (#1073).
      assertUpdatesKeepGrounded:
        FactService.prototype.assertUpdatesKeepGrounded,
      submitBinaryFact: jest.fn().mockResolvedValue({ fact_uid: "1" }),
      upsertFact: jest.fn().mockResolvedValue({ fact_uid: "1" }),
    };
    push = new PushService({} as any, factService);
  });

  it("refuses an update of a fact the caller may not change before writing any", async () => {
    await expect(
      push.persist(
        [draft("2000000001", OWN, true), draft("2000000012", PUBLIC)],
        userScope,
      ),
    ).rejects.toThrow(UPDATE_DENIED_MESSAGE);
    expect(factService.submitBinaryFact).not.toHaveBeenCalled();
    expect(factService.upsertFact).not.toHaveBeenCalled();
  });

  it("refuses moving a fact somewhere the caller may not write", async () => {
    await expect(
      push.persist([draft("2000000011", PUBLIC)], userScope),
    ).rejects.toThrow(UPDATE_DENIED_MESSAGE);
    expect(factService.upsertFact).not.toHaveBeenCalled();
  });

  it("updates a fact the caller may change, with their scope", async () => {
    const result = await push.persist([draft("2000000011", OWN)], userScope);

    const { fact_uid, isNew, ...updates } = draft("2000000011", OWN);
    expect(factService.upsertFact).toHaveBeenCalledWith(
      "2000000011",
      updates,
      userScope,
      { removing: [], adding: [] },
    );
    expect(result.failed).toEqual([]);
  });
});
