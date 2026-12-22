import { FactService } from "../../../fact/fact.service";
import { HistoryStatusRefusedError } from "../../../fact/wire-columns";
import { FactHandlers } from "../fact.handlers";
import { PullHandlers } from "../pull.handlers";

/**
 * #1452: every wire create and edit goes through fact/wire-columns.ts. A
 * client's successor_uid, latest_update and created_at are ignored, a
 * create keeps a stated effective_from and an edit ignores it, and a status
 * of replaced, history or deleted is refused before anything is written.
 * FactService is a mock whose calls are inspected.
 */
describe("FactHandlers and PullHandlers — history columns on the wire (#1452)", () => {
  const OWN = "1000000000";
  const callerScope = {
    visibleCollections: [OWN],
    writableCollections: [OWN],
    isAdmin: false,
  };
  const STATED = "1999-05-04T00:00:00.000Z";
  const history = {
    effective_from: STATED,
    successor_uid: "2000000001",
    latest_update: "2001-01-01T00:00:00.000Z",
    created_at: "2002-02-02T00:00:00.000Z",
  };
  const draft = (extra: Record<string, any> = {}) => ({
    lh_object_uid: "1000000001",
    lh_object_name: "thing",
    rel_type_uid: "1225",
    rh_object_uid: "730044",
    rh_object_name: "physical object",
    collection_uid: OWN,
    ...history,
    ...extra,
  });

  let factService: Record<string, jest.Mock>;
  let pushService: Record<string, jest.Mock>;
  let facts: FactHandlers;
  let pull: PullHandlers;

  const expectCreateCleaned = (fact: any) => {
    expect(fact.effective_from).toBe(STATED);
    expect(fact).not.toHaveProperty("successor_uid");
    expect(fact).not.toHaveProperty("latest_update");
    expect(fact).not.toHaveProperty("created_at");
  };
  const expectEditCleaned = (changes: any) => {
    for (const column of [
      "effective_from",
      "successor_uid",
      "latest_update",
      "created_at",
    ]) {
      expect(changes).not.toHaveProperty(column);
    }
  };

  beforeEach(() => {
    factService = {
      submitBinaryFact: jest.fn(async (fact) => ({ fact_uid: "2", ...fact })),
      submitBinaryFacts: jest.fn(async (fs) => ({ facts: fs })),
      assertCreatesAllowed: jest.fn(async () => undefined),
      validateFact: jest.fn(async () => ({ valid: true })),
      checkBatch: jest.fn(async () => ({ valid: true, validationErrors: [] })),
      relateByTriple: jest.fn(async () => ({ fact_uid: "3" })),
      upsertFact: jest.fn(async (uid, changes) => ({
        fact_uid: uid,
        ...changes,
      })),
      upsertFactsBatch: jest.fn(async () => ({ successful: [], failed: [] })),
    };
    pushService = {
      prepareDraftsForPersist: jest.fn(async (ds) => ds),
      persist: jest.fn(async () => ({ success: true })),
    };
    facts = new FactHandlers(factService as any, {} as any);
    pull = new PullHandlers({} as any, pushService as any);
  });

  it("fact:create keeps effective_from and ignores successor_uid, latest_update and created_at", async () => {
    await facts.handleFactCreate({ ...draft(), callerScope } as any, {} as any);
    const [fact, scope] = factService.submitBinaryFact.mock.calls[0];
    expectCreateCleaned(fact);
    expect(fact).toMatchObject({
      lh_object_uid: "1000000001",
      collection_uid: OWN,
    });
    expect(scope).toEqual(callerScope);
  });

  it("fact:submitFact keeps effective_from and ignores successor_uid, latest_update and created_at", async () => {
    await facts.handleFactSubmitFact(
      { ...draft(), callerScope } as any,
      {} as any,
    );
    expectCreateCleaned(factService.validateFact.mock.calls[0][0]);
    expectCreateCleaned(factService.submitBinaryFact.mock.calls[0][0]);
  });

  it("fact:submitBatch keeps effective_from and ignores successor_uid, latest_update and created_at in every fact", async () => {
    await facts.handleFactSubmitBatch(
      { facts: [draft(), draft({ lh_object_uid: "1000000002" })], callerScope },
      {} as any,
    );
    // the check sees what will be written
    const checked = factService.checkBatch.mock.calls[0][0];
    const written = factService.submitBinaryFacts.mock.calls[0][0];
    expect(written).toHaveLength(2);
    [...checked, ...written].forEach(expectCreateCleaned);
  });

  it("fact:relateByTriple keeps effective_from and ignores successor_uid, latest_update and created_at", async () => {
    await facts.handleRelateByTriple(
      {
        lh_object_uid: "1000000001",
        rel_type_uid: "1225",
        rh_object_uid: "730044",
        collection_uid: OWN,
        ...history,
        callerScope,
      },
      {} as any,
    );
    const [lh, rel, rh, additional] = factService.relateByTriple.mock.calls[0];
    expect([lh, rel, rh]).toEqual(["1000000001", "1225", "730044"]);
    expectCreateCleaned(additional);
    expect(additional.collection_uid).toBe(OWN);
  });

  it("push:persist cleans a draft by its fact UID: a temp UID is a create, any other an edit", async () => {
    await pull.handlePushPersist(
      {
        drafts: [
          draft({ fact_uid: "5" }),
          draft({ fact_uid: "2000000099", partial_definition: "edited" }),
        ],
        callerScope,
      },
      {} as any,
    );
    const [created, edited] =
      pushService.prepareDraftsForPersist.mock.calls[0][0];
    expect(created.fact_uid).toBe("5");
    expectCreateCleaned(created);
    expect(edited.fact_uid).toBe("2000000099");
    expect(edited.partial_definition).toBe("edited");
    expectEditCleaned(edited);
  });

  it("fact:update applies the other changes and ignores effective_from, successor_uid, latest_update and created_at", async () => {
    await facts.handleFactUpdate(
      {
        fact_uid: "2000000010",
        partial_definition: "new",
        ...history,
        callerScope,
      },
      {} as any,
    );
    const [uid, changes, scope] = factService.upsertFact.mock.calls[0];
    expect(uid).toBe("2000000010");
    expect(changes).toEqual({ partial_definition: "new" });
    expect(scope).toEqual(callerScope);
  });

  it("fact:upsert applies the other changes and ignores effective_from, successor_uid, latest_update and created_at", async () => {
    await facts.handleFactUpsert(
      {
        fact_uid: "2000000011",
        rh_object_uid: "730067",
        ...history,
        callerScope,
      },
      {} as any,
    );
    const [uid, changes] = factService.upsertFact.mock.calls[0];
    expect(uid).toBe("2000000011");
    expect(changes).toEqual({ rh_object_uid: "730067" });
  });

  it("fact:upsertBatch cleans each update and keeps its fact UID", async () => {
    await facts.handleFactUpsertBatch(
      {
        updates: [
          { fact_uid: "2000000012", partial_definition: "a", ...history },
          { fact_uid: "2000000013", approval_status: "accepted", ...history },
        ],
        callerScope,
      },
      {} as any,
    );
    const [updates, scope] = factService.upsertFactsBatch.mock.calls[0];
    expect(updates).toEqual([
      { fact_uid: "2000000012", partial_definition: "a" },
      { fact_uid: "2000000013", approval_status: "accepted" },
    ]);
    expect(scope).toEqual(callerScope);
  });

  it("an edit that names only ignored columns has no fields to update", async () => {
    // The real upsertFact's first check, which needs nothing else
    const real = Object.create(FactService.prototype) as FactService;
    factService.upsertFact.mockImplementation((uid, changes, scope) =>
      real.upsertFact(uid, changes, scope),
    );
    await expect(
      facts.handleFactUpdate(
        { fact_uid: "2000000014", ...history, callerScope },
        {} as any,
      ),
    ).rejects.toThrow("No fields to update");
    expect(factService.upsertFact.mock.calls[0][1]).toEqual({});
  });

  it("a status of replaced, history or deleted is refused on every wire create and edit, and nothing is written", async () => {
    for (const status of ["replaced", "History", " DELETED "]) {
      const actions: Array<() => Promise<unknown>> = [
        () =>
          facts.handleFactCreate(
            { ...draft({ approval_status: status }), callerScope } as any,
            {} as any,
          ),
        () =>
          facts.handleFactSubmitFact(
            { ...draft({ approval_status: status }), callerScope } as any,
            {} as any,
          ),
        () =>
          facts.handleFactSubmitBatch(
            {
              facts: [draft(), draft({ approval_status: status })],
              callerScope,
            },
            {} as any,
          ),
        () =>
          facts.handleRelateByTriple(
            {
              lh_object_uid: "1000000001",
              rel_type_uid: "1225",
              rh_object_uid: "730044",
              approval_status: status,
              callerScope,
            },
            {} as any,
          ),
        () =>
          facts.handleFactUpdate(
            { fact_uid: "2000000020", approval_status: status, callerScope },
            {} as any,
          ),
        () =>
          facts.handleFactUpsert(
            { fact_uid: "2000000021", approval_status: status, callerScope },
            {} as any,
          ),
        () =>
          facts.handleFactUpsertBatch(
            {
              updates: [
                { fact_uid: "2000000022", partial_definition: "ok" },
                { fact_uid: "2000000023", approval_status: status },
              ],
              callerScope,
            },
            {} as any,
          ),
        () =>
          pull.handlePushPersist(
            {
              drafts: [draft({ fact_uid: "6", approval_status: status })],
              callerScope,
            },
            {} as any,
          ),
        () =>
          pull.handlePushPersist(
            {
              drafts: [{ fact_uid: "2000000024", approval_status: status }],
              callerScope,
            },
            {} as any,
          ),
      ];
      for (const action of actions) {
        await expect(action()).rejects.toThrow(HistoryStatusRefusedError);
      }
    }
    for (const write of [
      "submitBinaryFact",
      "submitBinaryFacts",
      "validateFact",
      "checkBatch",
      "relateByTriple",
      "upsertFact",
      "upsertFactsBatch",
    ]) {
      expect([write, factService[write].mock.calls.length]).toEqual([write, 0]);
    }
    expect(pushService.prepareDraftsForPersist).not.toHaveBeenCalled();
    expect(pushService.persist).not.toHaveBeenCalled();
  });

  it("approval_status proposed and accepted pass every wire create unchanged", async () => {
    for (const status of ["proposed", "accepted"]) {
      jest.clearAllMocks();
      await facts.handleFactCreate(
        { ...draft({ approval_status: status }), callerScope } as any,
        {} as any,
      );
      await facts.handleFactSubmitFact(
        { ...draft({ approval_status: status }), callerScope } as any,
        {} as any,
      );
      await facts.handleFactSubmitBatch(
        { facts: [draft({ approval_status: status })], callerScope },
        {} as any,
      );
      await facts.handleRelateByTriple(
        {
          lh_object_uid: "1000000001",
          rel_type_uid: "1225",
          rh_object_uid: "730044",
          approval_status: status,
          callerScope,
        },
        {} as any,
      );
      await pull.handlePushPersist(
        {
          drafts: [draft({ fact_uid: "7", approval_status: status })],
          callerScope,
        },
        {} as any,
      );
      const sent = [
        factService.submitBinaryFact.mock.calls[0][0],
        factService.submitBinaryFact.mock.calls[1][0],
        factService.submitBinaryFacts.mock.calls[0][0][0],
        factService.relateByTriple.mock.calls[0][3],
        pushService.prepareDraftsForPersist.mock.calls[0][0][0],
      ];
      for (const fact of sent) expect(fact.approval_status).toBe(status);
    }
  });
});
