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
import { deleteFactQuery } from "../../graph/queries.pg";
import { staysDefinedQuery } from "../grounding";
import {
  assertValueUnused,
  valueUsesQuery,
  ValueInUseError,
} from "../value-in-use";
import { Uid } from "@relica/types";

/**
 * #1122: a value's link to its kind (`teal > 1726 > colour`) can't be
 * deleted while another fact mentions the value. Uses the caller can't see
 * give the usual opaque denial (#898).
 *
 * Own collection 500 is writable; public 600 is visible; 700 is unseen.
 */
const OWN = "500";
const PUBLIC = "600";
const HIDDEN = "700";
const TEAL = "1001";

const userScope: DeleteScope = {
  visibleCollections: [OWN, PUBLIC],
  writableCollections: [OWN],
  isAdmin: false,
};

const tealLink = (fact_uid: Uid = "1") => ({
  fact_uid,
  lh_object_uid: TEAL,
  lh_object_name: "teal",
  rel_type_uid: "1726",
  rh_object_uid: "550003",
  collection_uid: OWN,
});

const use = (fact_uid: Uid, collection_uid: Uid | null = OWN) => ({
  fact_uid,
  collection_uid,
  lh_object_name: `car ${fact_uid}-colour`,
  rel_type_name: "is qualified as",
  rh_object_name: "teal",
});

describe("assertValueUnused", () => {
  it("passes a value nothing else mentions", () => {
    expect(() => assertValueUnused("teal", [], userScope)).not.toThrow();
  });

  it("names the one fact that still uses it", () => {
    expect(() => assertValueUnused("teal", [use("9")], userScope)).toThrow(
      new ValueInUseError(
        '"teal" is still used by another fact, so it can\'t be deleted: car 9-colour is qualified as teal (fact 9). Remove that fact first.',
      ),
    );
  });

  it("names the first three of several, and counts the rest", () => {
    expect(() =>
      assertValueUnused(
        "teal",
        [use("1"), use("2"), use("3"), use("4"), use("5", null)],
        userScope,
      ),
    ).toThrow(
      '"teal" is still used by 5 other facts, so it can\'t be deleted: car 1-colour is qualified as teal (fact 1); car 2-colour is qualified as teal (fact 2); car 3-colour is qualified as teal (fact 3); and 2 more. Remove those first.',
    );
  });

  it("gives the opaque denial when a use is hidden from the caller", () => {
    expect(() =>
      assertValueUnused("teal", [use("1"), use("2", HIDDEN)], userScope),
    ).toThrow(DELETE_DENIED_MESSAGE);
  });

  it("sees everything for an internal (null) scope", () => {
    expect(() => assertValueUnused("teal", [use("2", HIDDEN)], null)).toThrow(
      ValueInUseError,
    );
  });
});

describe("FactService deletes — a value in use (#1122)", () => {
  let factService: FactService;
  let client: { query: jest.Mock; release: jest.Mock };
  let graphService: { getClient: jest.Mock; execQuery: jest.Mock };
  let getFactInternal: jest.Mock;
  let uses: any[];

  const deleteQueries = () =>
    client.query.mock.calls.filter(([sql]) => sql === deleteFactQuery);
  const usesQueries = () =>
    client.query.mock.calls.filter(([sql]) => sql === valueUsesQuery);

  beforeEach(async () => {
    uses = [];
    client = {
      query: jest.fn(async (sql: string) =>
        sql === valueUsesQuery
          ? { rows: uses }
          : sql === staysDefinedQuery
            ? { rows: [{ defined: true, mentioned: true }] }
            : {},
      ),
      release: jest.fn(),
    };
    graphService = {
      getClient: jest.fn().mockResolvedValue(client),
      execQuery: jest.fn(async (sql: string) =>
        sql === valueUsesQuery
          ? uses
          : sql === staysDefinedQuery
            ? [{ defined: true, mentioned: true }]
            : [],
      ),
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
    it("deletes a value link nothing else uses", async () => {
      getFactInternal.mockResolvedValue(tealLink());

      await expect(
        factService.deleteFact("1", userScope),
      ).resolves.toMatchObject({ result: "success" });
      expect(usesQueries()[0][1]).toEqual([TEAL, ["1"]]);
      expect(deleteQueries()).toHaveLength(1);
    });

    it("refuses a value link still in use, and deletes nothing", async () => {
      getFactInternal.mockResolvedValue(tealLink());
      uses = [use("9")];

      await expect(factService.deleteFact("1", userScope)).rejects.toThrow(
        ValueInUseError,
      );
      expect(deleteQueries()).toHaveLength(0);
      expect(client.query).toHaveBeenCalledWith("ROLLBACK");
      expect(client.release).toHaveBeenCalled();
    });

    it("denies opaquely when a use is in a collection the caller can’t see", async () => {
      getFactInternal.mockResolvedValue(tealLink());
      uses = [use("9", HIDDEN)];

      await expect(factService.deleteFact("1", userScope)).rejects.toThrow(
        DELETE_DENIED_MESSAGE,
      );
      expect(deleteQueries()).toHaveLength(0);
    });

    it("checks the access before the uses", async () => {
      getFactInternal.mockResolvedValue({
        ...tealLink(),
        collection_uid: PUBLIC,
      });
      uses = [use("9")];

      await expect(factService.deleteFact("1", userScope)).rejects.toThrow(
        DELETE_DENIED_MESSAGE,
      );
      expect(usesQueries()).toHaveLength(0);
    });

    it("doesn’t look for uses when deleting any other fact", async () => {
      getFactInternal.mockResolvedValue({
        ...tealLink(),
        rel_type_uid: "5020",
      });
      uses = [use("9")];

      await factService.deleteFact("1", userScope);

      expect(usesQueries()).toHaveLength(0);
      expect(deleteQueries()).toHaveLength(1);
    });
  });

  describe("deleteFacts", () => {
    it("refuses the whole batch before deleting anything", async () => {
      getFactInternal.mockImplementation(async (uid: Uid) =>
        uid === "1"
          ? tealLink("1")
          : { ...tealLink(uid), rel_type_uid: "5020" },
      );
      uses = [use("9")];

      await expect(
        factService.deleteFacts(["2", "1"], userScope),
      ).rejects.toThrow(ValueInUseError);
      expect(deleteQueries()).toHaveLength(0);
      expect(graphService.execQuery).toHaveBeenCalledWith(valueUsesQuery, [
        TEAL,
        ["2", "1"],
      ]);
    });

    it("lets uses in the same batch go with the value link", async () => {
      getFactInternal.mockImplementation(async (uid: Uid) =>
        uid === "1"
          ? tealLink("1")
          : { ...tealLink(uid), rel_type_uid: "5020" },
      );

      await factService.deleteFacts(["9", "1"], userScope);

      expect(usesQueries().map(([, params]) => params)).toEqual([
        [TEAL, ["1", "9", "1"]],
      ]);
      expect(deleteQueries()).toHaveLength(2);
    });
  });
});
