import { Test, TestingModule } from "@nestjs/testing";
import {
  DELETE_DENIED_MESSAGE,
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
import { classifyDeleteAccess, requireDeleteScope } from "../delete-access";
import { deleteFactQuery } from "../../graph/queries.pg";
import { Uid } from "@relica/types";

/**
 * #1045: fact deletes enforce the caller's scope at the mutation.
 *
 * Own collection 500 is writable; public collection 600 is visible only;
 * collection 700 is unseen.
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

const factIn = (fact_uid: Uid, collection_uid: Uid | null) => ({
  fact_uid,
  lh_object_uid: "1001",
  rel_type_uid: "5935",
  rh_object_uid: "1002",
  collection_uid,
});

describe("classifyDeleteAccess", () => {
  it("allows everything for an internal (null) scope", () => {
    expect(classifyDeleteAccess(HIDDEN, null)).toBe("allowed");
  });

  it("allows the caller’s own collection", () => {
    expect(classifyDeleteAccess(OWN, userScope)).toBe("allowed");
  });

  it("forbids a visible collection the caller can’t write", () => {
    expect(classifyDeleteAccess(PUBLIC, userScope)).toBe("forbidden");
  });

  it("lets an admin delete in any visible collection", () => {
    expect(classifyDeleteAccess(PUBLIC, adminScope)).toBe("allowed");
  });

  it("reports an unseen collection as unseen, even for admins", () => {
    expect(classifyDeleteAccess(HIDDEN, userScope)).toBe("unseen");
    expect(classifyDeleteAccess(HIDDEN, adminScope)).toBe("unseen");
  });

  it("keeps global (NULL) facts admin-only", () => {
    for (const global of [null, undefined]) {
      expect(classifyDeleteAccess(global, userScope)).toBe("forbidden");
      expect(classifyDeleteAccess(global, adminScope)).toBe("allowed");
    }
  });

  it('never reads "0" as global: it is no collection, so nobody sees it (#30)', () => {
    expect(classifyDeleteAccess("0", userScope)).toBe("unseen");
    expect(classifyDeleteAccess("0", adminScope)).toBe("unseen");
  });
});

describe("requireDeleteScope", () => {
  it("returns a well-formed scope", () => {
    expect(requireDeleteScope({ deleteScope: userScope })).toEqual(userScope);
  });

  it.each([
    [{}],
    [{ deleteScope: null }],
    [{ deleteScope: { visibleCollections: [OWN] } }],
  ])("rejects a missing or malformed scope: %j", (payload) => {
    expect(() => requireDeleteScope(payload)).toThrow(
      "deleteScope is required",
    );
  });
});

describe("FactService deletes — caller scope (#1045)", () => {
  let factService: FactService;
  let client: { query: jest.Mock; release: jest.Mock };
  let graphService: { getClient: jest.Mock; execQuery: jest.Mock };
  let getFactInternal: jest.Mock;

  const deleteQueries = () =>
    client.query.mock.calls.filter(([sql]) => sql === deleteFactQuery);

  beforeEach(async () => {
    client = { query: jest.fn().mockResolvedValue({}), release: jest.fn() };
    graphService = {
      getClient: jest.fn().mockResolvedValue(client),
      execQuery: jest.fn(),
    };
    getFactInternal = jest.fn();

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
        { provide: UIDService, useValue: {} },
        { provide: QueryService, useValue: {} },
        { provide: EntityService, useValue: {} },
        {
          provide: GellishBaseService,
          useValue: { _getFactInternal: getFactInternal },
        },
        { provide: ValidationService, useValue: {} },
      ],
    }).compile();

    factService = module.get(FactService);
  });

  describe("deleteFact", () => {
    it("deletes a fact in the caller’s own collection", async () => {
      getFactInternal.mockResolvedValue(factIn("1", OWN));

      const result = await factService.deleteFact("1", userScope);

      expect(result).toMatchObject({ result: "success", uid: "1" });
      expect(deleteQueries()).toHaveLength(1);
    });

    it("answers an unseen fact exactly like a missing one", async () => {
      getFactInternal.mockResolvedValue(factIn("1", HIDDEN));
      const unseen = await factService.deleteFact("1", userScope);

      getFactInternal.mockResolvedValue(null);
      const missing = await factService.deleteFact("2", userScope);

      expect(unseen).toBe(false);
      expect(missing).toBe(false);
      expect(deleteQueries()).toHaveLength(0);
    });

    it("denies a visible fact the caller can’t write, without deleting", async () => {
      getFactInternal.mockResolvedValue(factIn("1", PUBLIC));

      await expect(factService.deleteFact("1", userScope)).rejects.toThrow(
        DELETE_DENIED_MESSAGE,
      );
      expect(deleteQueries()).toHaveLength(0);
      expect(client.query).toHaveBeenCalledWith("ROLLBACK");
      expect(client.release).toHaveBeenCalled();
    });

    it("denies a global fact to a non-admin, allows it for an admin", async () => {
      getFactInternal.mockResolvedValue(factIn("1", null));
      await expect(factService.deleteFact("1", userScope)).rejects.toThrow(
        DELETE_DENIED_MESSAGE,
      );

      getFactInternal.mockResolvedValue(factIn("1", null));
      await expect(
        factService.deleteFact("1", adminScope),
      ).resolves.toMatchObject({ result: "success" });
      expect(deleteQueries()).toHaveLength(1);
    });

    it("lets an admin delete in a visible public collection", async () => {
      getFactInternal.mockResolvedValue(factIn("1", PUBLIC));

      await expect(
        factService.deleteFact("1", adminScope),
      ).resolves.toMatchObject({ result: "success" });
    });

    it("does not check scope for internal (null) callers", async () => {
      getFactInternal.mockResolvedValue(factIn("1", HIDDEN));

      await expect(factService.deleteFact("1", null)).resolves.toMatchObject({
        result: "success",
      });
    });
  });

  describe("deleteFacts", () => {
    it("denies the whole batch when any fact is unwritable, deleting none", async () => {
      getFactInternal.mockImplementation(async (uid) =>
        uid === "2" ? factIn("2", PUBLIC) : factIn(uid, OWN),
      );

      await expect(
        factService.deleteFacts(["1", "2", "3"], userScope),
      ).rejects.toThrow(DELETE_DENIED_MESSAGE);
      expect(graphService.getClient).not.toHaveBeenCalled();
    });

    it("skips unseen facts like missing ones and deletes the rest", async () => {
      getFactInternal.mockImplementation(async (uid) =>
        uid === "2" ? factIn("2", HIDDEN) : factIn(uid, OWN),
      );

      const results = await factService.deleteFacts(["1", "2"], userScope);

      expect(results[0]).toMatchObject({ result: "success" });
      expect(results[1]).toBe(false);
      expect(deleteQueries()).toHaveLength(1);
    });
  });

  describe("unrelateByTriple", () => {
    it("limits the triple lookup to visible collections", async () => {
      graphService.execQuery.mockResolvedValue([]);

      await factService.unrelateByTriple("1001", "5935", "1002", userScope);

      expect(graphService.execQuery).toHaveBeenCalledWith(expect.any(String), [
        "1001",
        "5935",
        "1002",
        [OWN, PUBLIC],
      ]);
    });

    it("reports failure when the found fact is not deleted", async () => {
      graphService.execQuery.mockResolvedValue([{ fact_uid: "1" }]);
      getFactInternal.mockResolvedValue(null); // vanished between lookup and delete

      const result = await factService.unrelateByTriple(
        "1001",
        "5935",
        "1002",
        userScope,
      );

      expect(result.success).toBe(false);
      expect(result).not.toHaveProperty("fact_uid");
    });

    it("propagates a denial for a visible but unwritable fact", async () => {
      graphService.execQuery.mockResolvedValue([{ fact_uid: "1" }]);
      getFactInternal.mockResolvedValue(factIn("1", PUBLIC));

      await expect(
        factService.unrelateByTriple("1001", "5935", "1002", userScope),
      ).rejects.toThrow(DELETE_DENIED_MESSAGE);
    });

    it("deletes a writable fact and reports success", async () => {
      graphService.execQuery.mockResolvedValue([{ fact_uid: "1" }]);
      getFactInternal.mockResolvedValue(factIn("1", OWN));

      const result = await factService.unrelateByTriple(
        "1001",
        "5935",
        "1002",
        userScope,
      );

      expect(result).toMatchObject({ success: true, fact_uid: "1" });
    });

    it("refuses a triple several facts share, listing them by fact UID (#810)", async () => {
      graphService.execQuery.mockResolvedValue([
        {
          fact_uid: "2000000254",
          lh_object_name: "living room",
          rel_type_name: "is a part of",
          rh_object_name: "Apt 302",
        },
        {
          fact_uid: "2000000277",
          lh_object_name: "living room",
          rel_type_name: "is a part of",
          rh_object_name: "Apt 302",
        },
      ]);

      const result = await factService.unrelateByTriple(
        "1001",
        "1190",
        "1002",
        userScope,
      );

      expect(result).toEqual({
        success: false,
        message:
          "2 facts match (1001, 1190, 1002); delete the one you mean by its fact UID: " +
          "2000000254 (living room is a part of Apt 302), 2000000277 (living room is a part of Apt 302)",
        matches: [
          {
            fact_uid: "2000000254",
            lh_object_name: "living room",
            rel_type_name: "is a part of",
            rh_object_name: "Apt 302",
          },
          {
            fact_uid: "2000000277",
            lh_object_name: "living room",
            rel_type_name: "is a part of",
            rh_object_name: "Apt 302",
          },
        ],
      });
      expect(deleteQueries()).toHaveLength(0);
    });
  });
});
