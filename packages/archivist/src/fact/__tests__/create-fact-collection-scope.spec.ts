import { Test, TestingModule } from "@nestjs/testing";
import {
  CREATE_DENIED_MESSAGE,
  DeleteScope,
} from "@relica/websocket-contracts";
import { FactService } from "../fact.service";
import { GraphServicePg } from "../../graph/graph.service.pg";
import { CacheService } from "../../cache/cache.service";
import { UIDService } from "../../uid/uid.service";
import { QueryService } from "../../query/query.service";
import { EntityService } from "../../entity/entity.service";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { ValidationService } from "../../validation/validation.service";
import { assertCreateAccess } from "../create-access";
import { publicCollectionsQuery } from "../public-collections";
import { seenDefinitionsQuery } from "../visibility-access";
import { FactHandlers } from "../../websocket/handlers/fact.handlers";
import { PullHandlers } from "../../websocket/handlers/pull.handlers";
import { PushService } from "../../pull/push.service";
import { EntityRetrievalService } from "../../entity-retrieval/entity-retrieval.service";
import { Uid } from "@relica/types";

const OWN = "500";
const PUBLIC = "600";
const HIDDEN = "700";
const UNSEEN: Uid = "1009";

const asRow = (uid: Uid) => ({ uid });

const userScope: DeleteScope = {
  visibleCollections: [OWN, PUBLIC],
  writableCollections: [OWN],
  isAdmin: false,
};
const adminScope: DeleteScope = { ...userScope, isAdmin: true };

const draft = (collection_uid: any, extra: Record<string, any> = {}) => ({
  lh_object_uid: "1001",
  rel_type_uid: "5935",
  rh_object_uid: "1002",
  collection_uid,
  ...extra,
});

describe("assertCreateAccess", () => {
  it("lets a user write to their own collection only", () => {
    expect(() => assertCreateAccess([draft(OWN)], userScope)).not.toThrow();
    for (const collection of [PUBLIC, HIDDEN, 0, null, undefined]) {
      expect(() => assertCreateAccess([draft(collection)], userScope)).toThrow(
        CREATE_DENIED_MESSAGE,
      );
    }
  });

  it("lets an admin write to what they can see, and global", () => {
    for (const collection of [OWN, PUBLIC, null, undefined]) {
      expect(() =>
        assertCreateAccess([draft(collection)], adminScope),
      ).not.toThrow();
    }
  });

  it("never reads 0 as global: it is no collection, even for admins (#30)", () => {
    for (const collection of [0, "0"]) {
      expect(() => assertCreateAccess([draft(collection)], adminScope)).toThrow(
        CREATE_DENIED_MESSAGE,
      );
    }
  });

  it("refuses an unseen collection, even for admins, with the same message", () => {
    expect(() => assertCreateAccess([draft(HIDDEN)], adminScope)).toThrow(
      CREATE_DENIED_MESSAGE,
    );
  });

  it("allows anything for an internal (null) scope", () => {
    expect(() => assertCreateAccess([draft(HIDDEN)], null)).not.toThrow();
  });
});

describe("FactService creates — caller scope (#1102)", () => {
  let factService: FactService;
  let client: { query: jest.Mock; release: jest.Mock };
  let graphService: {
    getClient: jest.Mock;
    execQuery: jest.Mock;
    execWriteQuery: jest.Mock;
  };
  let uidService: { reserveEntityUID: jest.Mock; reserveFactUID: jest.Mock };

  const insertParams = () =>
    client.query.mock.calls.find(([sql]) => String(sql).includes("INSERT"))[1];

  beforeEach(async () => {
    client = {
      query: jest.fn(async (sql: string) =>
        String(sql).includes("INSERT")
          ? { rows: [{ fact_uid: "2000000001", rel_type_uid: "5935" }] }
          : {},
      ),
      release: jest.fn(),
    };
    graphService = {
      getClient: jest.fn().mockResolvedValue(client),
      execQuery: jest.fn(async (sql: string, params: any[]) =>
        sql === seenDefinitionsQuery
          ? params[0].filter((uid: Uid) => uid !== UNSEEN).map(asRow)
          : sql === publicCollectionsQuery
            ? [asRow(PUBLIC)]
            : [],
      ),
      execWriteQuery: jest.fn().mockResolvedValue([{ fact_uid: "2000000001" }]),
    };
    uidService = {
      reserveEntityUID: jest.fn(async (n: number) =>
        Array.from({ length: n }, (_, i) => String(1900000000 + i)),
      ),
      reserveFactUID: jest.fn(async (n: number) =>
        Array.from({ length: n }, (_, i) => String(2000000001 + i)),
      ),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactService,
        { provide: GraphServicePg, useValue: graphService },
        {
          provide: CacheService,
          useValue: {
            reconcile: jest.fn(),
            allDescendantsOf: jest.fn(async () => []),
          },
        },
        { provide: UIDService, useValue: uidService },
        { provide: QueryService, useValue: {} },
        { provide: EntityService, useValue: {} },
        {
          provide: GellishBaseService,
          useValue: {
            getNames: jest.fn(async (uid: Uid) =>
              uid === OWN ? ["Hugo's Facts"] : [],
            ),
          },
        },
        { provide: ValidationService, useValue: {} },
      ],
    }).compile();

    factService = module.get(FactService);
  });

  it("refuses a batch with one unwritable fact before reserving or writing anything", async () => {
    await expect(
      factService.submitBinaryFacts([draft(OWN), draft(PUBLIC)], userScope),
    ).rejects.toThrow(CREATE_DENIED_MESSAGE);

    expect(uidService.reserveFactUID).not.toHaveBeenCalled();
    expect(graphService.getClient).not.toHaveBeenCalled();
  });

  it("refuses a single global fact for a user before reserving", async () => {
    await expect(
      factService.submitBinaryFact(draft(null), userScope),
    ).rejects.toThrow(CREATE_DENIED_MESSAGE);

    expect(uidService.reserveFactUID).not.toHaveBeenCalled();
    expect(graphService.execWriteQuery).not.toHaveBeenCalled();
  });

  it("refuses relateByTriple before looking anything up", async () => {
    await expect(
      factService.relateByTriple(
        "1001",
        "5935",
        "1002",
        { collection_uid: PUBLIC } as any,
        userScope,
      ),
    ).rejects.toThrow(CREATE_DENIED_MESSAGE);

    expect(graphService.execQuery).not.toHaveBeenCalled();
  });

  it("relateByTriple finds an existing triple only where the caller can see it", async () => {
    await factService
      .relateByTriple(
        "1001",
        "5935",
        "1002",
        { collection_uid: OWN } as any,
        userScope,
      )
      .catch(() => undefined);

    const [, params] = graphService.execQuery.mock.calls.find(([sql]) =>
      sql.includes("collection_uid = ANY($4)"),
    )!;
    expect(params[3]).toEqual([OWN, PUBLIC]);
  });

  it("stores the collection name from the uid, ignoring the caller’s", async () => {
    await factService.submitBinaryFacts(
      [draft(OWN, { collection_name: "Everyone’s Facts" })],
      userScope,
    );

    expect(insertParams()[10]).toBe("Hugo's Facts");
  });

  it("writes English when the fact names no language", async () => {
    await factService.submitBinaryFacts([draft(OWN)], userScope);

    expect(insertParams().slice(11, 13)).toEqual(["910036", "English"]);
  });

  it("keeps a language the fact names", async () => {
    await factService.submitBinaryFacts(
      [draft(OWN, { language_uid: "910037", language: "Dutch" })],
      userScope,
    );

    expect(insertParams().slice(11, 13)).toEqual(["910037", "Dutch"]);
  });

  it("gives temporary UIDs 1–99 new UIDs and keeps 100 as it is (#1263)", async () => {
    await factService.submitBinaryFacts(
      [draft(OWN, { lh_object_uid: "99", rh_object_uid: "100" })],
      userScope,
    );

    expect(insertParams().slice(1, 3)).toEqual(["1900000000", "100"]);
  });

  it("keeps a single fact's 100: only 1–99 are new things (#1263)", async () => {
    await factService.submitBinaryFact(
      draft(OWN, { lh_object_uid: "99", rh_object_uid: "100" }),
      userScope,
    );

    const [, params] = graphService.execWriteQuery.mock.calls.find(
      ([, p]) => Array.isArray(p) && p.length > 20,
    );
    expect(params.slice(1, 3)).toEqual(["1900000000", "100"]);
  });

  it("refuses a fact naming a thing the caller can't see before reserving anything (#190)", async () => {
    const hidden = draft(OWN, { rh_object_uid: UNSEEN });
    await expect(
      factService.submitBinaryFact(hidden, userScope),
    ).rejects.toThrow(`${UNSEEN} is unavailable`);
    await expect(
      factService.submitBinaryFacts([draft(OWN), hidden], userScope),
    ).rejects.toThrow(`${UNSEEN} is unavailable`);
    expect(uidService.reserveFactUID).not.toHaveBeenCalled();
    expect(uidService.reserveEntityUID).not.toHaveBeenCalled();
  });

  it("writes anywhere for an internal (null) caller", async () => {
    await factService.submitBinaryFacts([draft(HIDDEN)], null);

    expect(insertParams()[9]).toBe(HIDDEN);
  });
});

describe("FactHandlers creates — caller scope on the wire (#1102)", () => {
  let factService: {
    assertCreatesAllowed: jest.Mock;
    assertMayStore: FactService["assertMayStore"];
    validateFact: jest.Mock;
    checkBatch: jest.Mock;
    submitBinaryFact: jest.Mock;
    submitBinaryFacts: jest.Mock;
    relateByTriple: jest.Mock;
  };
  let handlers: FactHandlers;

  beforeEach(() => {
    factService = {
      assertCreatesAllowed: jest.fn(async () => undefined),
      assertMayStore: FactService.prototype.assertMayStore,
      validateFact: jest.fn().mockResolvedValue({ valid: true }),
      checkBatch: jest
        .fn()
        .mockResolvedValue({ valid: true, validationErrors: [] }),
      submitBinaryFact: jest.fn().mockResolvedValue({ fact_uid: "1" }),
      submitBinaryFacts: jest.fn().mockResolvedValue({ facts: [] }),
      relateByTriple: jest.fn().mockResolvedValue({ fact_uid: "1" }),
    };
    handlers = new FactHandlers(
      factService as any,
      { getNames: jest.fn().mockResolvedValue(["x"]) } as any,
    );
  });

  it.each([
    ["a bare array", [draft(OWN)]],
    ["a batch without a scope", { facts: [draft(OWN)] }],
  ])("refuses %s", async (_, payload) => {
    await expect(
      handlers.handleFactSubmitBatch(payload, {} as any),
    ).rejects.toThrow("callerScope is required");
    expect(factService.submitBinaryFacts).not.toHaveBeenCalled();
  });

  it("refuses an unwritable batch before validating it", async () => {
    await expect(
      handlers.handleFactSubmitBatch(
        { facts: [draft(PUBLIC)], callerScope: userScope },
        {} as any,
      ),
    ).rejects.toThrow(CREATE_DENIED_MESSAGE);
    expect(factService.checkBatch).not.toHaveBeenCalled();
  });

  it("passes the scope on, and not as a fact field", async () => {
    await handlers.handleFactSubmitFact(
      { ...draft(OWN), callerScope: userScope } as any,
      {} as any,
    );

    const [fact, scope] = factService.submitBinaryFact.mock.calls[0];
    expect(scope).toEqual(userScope);
    expect(fact).not.toHaveProperty("callerScope");
  });

  it("requires a scope on fact:create and relateByTriple", async () => {
    await expect(
      handlers.handleFactCreate(draft(OWN) as any, {} as any),
    ).rejects.toThrow("callerScope is required");
    await expect(
      handlers.handleRelateByTriple(draft(OWN), {} as any),
    ).rejects.toThrow("callerScope is required");
  });
});

describe("push:persist creates — caller scope (#1102)", () => {
  it("requires a scope on the wire", async () => {
    const handlers = new PullHandlers({} as any, {} as any);

    await expect(
      handlers.handlePushPersist({ drafts: [draft(OWN)] }, {} as any),
    ).rejects.toThrow("callerScope is required");
  });

  it("refuses an unwritable new fact before writing any", async () => {
    const factService = {
      assertCreatesAllowed: FactService.prototype.assertCreatesAllowed,
      assertMayStore: FactService.prototype.assertMayStore,
      submitBinaryFact: jest.fn(),
      upsertFact: jest.fn(),
    };
    const push = new PushService({} as any, factService as any);

    await expect(
      push.persist(
        [
          { ...draft(OWN), fact_uid: "2000000001", isNew: true },
          { ...draft(PUBLIC), fact_uid: "2000000002", isNew: true },
        ],
        userScope,
      ),
    ).rejects.toThrow(CREATE_DENIED_MESSAGE);
    expect(factService.submitBinaryFact).not.toHaveBeenCalled();
  });
});

describe("collections list — writable by the create rule (#1102), public marked (#1312)", () => {
  const COLLECTION_ROWS = [
    { lh_object_uid: OWN, lh_object_name: "Own" },
    { lh_object_uid: PUBLIC, lh_object_name: "Public" },
  ];
  const service = (publicRows: any[] = [{ uid: String(PUBLIC) }]) =>
    new EntityRetrievalService(
      { allDescendantsOf: jest.fn().mockResolvedValue([]) } as any,
      {
        execQuery: jest.fn(async (query: string) =>
          query.includes("public fact collections")
            ? publicRows
            : COLLECTION_ROWS,
        ),
      } as any,
      {} as any,
    );

  it("marks what the caller may write to", async () => {
    const collections = await service().getCollections(
      false,
      [OWN, PUBLIC],
      userScope,
    );

    expect(collections.map((c) => [c.uid, c.writable])).toEqual([
      [OWN, true],
      [PUBLIC, false],
    ]);
  });

  it("marks nothing writable without a caller", async () => {
    const collections = await service().getCollections(false, [OWN, PUBLIC]);

    expect(collections[0]).not.toHaveProperty("writable");
  });

  it.each([
    ["with a caller", userScope],
    ["without a caller", undefined],
  ])("marks which collections are public, %s", async (_label, scope) => {
    const collections = await service().getCollections(
      false,
      [OWN, PUBLIC],
      scope,
    );

    expect(collections.map((c) => [c.uid, c.isPublic])).toEqual([
      [OWN, false],
      [PUBLIC, true],
    ]);
  });

  it("marks none public when there are no public collections", async () => {
    const collections = await service([]).getCollections(false, [OWN, PUBLIC]);

    expect(collections.map((c) => c.isPublic)).toEqual([false, false]);
  });
});
