import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { CREATE_DENIED_MESSAGE } from "@relica/websocket-contracts";
import {
  CollectionScopeService,
  describeFactCreate,
  describeFactCreateForRest,
  FactCreateRefusal,
  markCollections,
  rethrowDenial,
  toDeleteScope,
} from "./collection-scope.service";

describe("CollectionScopeService", () => {
  let service: CollectionScopeService;

  beforeEach(() => {
    // Create service with null dependencies — we only test enforceWriteAccess()
    // which is synchronous and doesn't use injected services
    service = new CollectionScopeService(null as any, null as any);
  });

  describe("enforceWriteAccess", () => {
    const visibleCollections = [500001, 500002];
    const defaultCollectionId = 500001;

    // --- Auto-fill from defaultCollectionId ---

    it("should auto-fill collection_uid from defaultCollectionId when absent", () => {
      const fact: Record<string, any> = { lh_object_uid: 1 };
      service.enforceWriteAccess(fact, visibleCollections, defaultCollectionId);
      expect(fact.collection_uid).toBe(500001);
    });

    it("should auto-fill collection_uid from defaultCollectionId when null", () => {
      const fact: Record<string, any> = { collection_uid: null };
      service.enforceWriteAccess(fact, visibleCollections, defaultCollectionId);
      expect(fact.collection_uid).toBe(500001);
    });

    it("should auto-fill collection_uid from defaultCollectionId when empty string", () => {
      const fact: Record<string, any> = { collection_uid: "" };
      service.enforceWriteAccess(fact, visibleCollections, defaultCollectionId);
      expect(fact.collection_uid).toBe(500001);
    });

    it("should not auto-fill when defaultCollectionId is null", () => {
      const fact: Record<string, any> = { collection_uid: undefined };
      service.enforceWriteAccess(fact, visibleCollections, null);
      // collection_uid remains undefined → Number(undefined) = NaN → falsy → set to 0
      expect(fact.collection_uid).toBe(0);
    });

    // --- Allow collection_uid 0 (globally visible) ---

    it("should allow collection_uid 0 (globally visible)", () => {
      const fact: Record<string, any> = { collection_uid: 0 };
      service.enforceWriteAccess(fact, visibleCollections, defaultCollectionId);
      expect(fact.collection_uid).toBe(0);
    });

    // --- Validate against visibleCollections ---

    it("should pass when collection_uid is in visibleCollections", () => {
      const fact: Record<string, any> = { collection_uid: 500002 };
      service.enforceWriteAccess(fact, visibleCollections, defaultCollectionId);
      expect(fact.collection_uid).toBe(500002);
    });

    it("should throw ForbiddenException when collection_uid is NOT in visibleCollections", () => {
      const fact: Record<string, any> = { collection_uid: 999999 };
      expect(() =>
        service.enforceWriteAccess(
          fact,
          visibleCollections,
          defaultCollectionId,
        ),
      ).toThrow(ForbiddenException);
    });

    it("should throw ForbiddenException with descriptive message for unauthorized collection", () => {
      const fact: Record<string, any> = { collection_uid: 999999 };
      expect(() =>
        service.enforceWriteAccess(
          fact,
          visibleCollections,
          defaultCollectionId,
        ),
      ).toThrow("Write access denied for collection_uid 999999");
    });

    // --- String coercion ---

    it("should coerce string collection_uid to number", () => {
      const fact: Record<string, any> = { collection_uid: "500001" };
      service.enforceWriteAccess(fact, visibleCollections, defaultCollectionId);
      expect(fact.collection_uid).toBe(500001);
    });

    // --- Non-numeric collection_uid ---

    it("should treat non-numeric collection_uid as 0 (globally visible)", () => {
      // Number('abc') = NaN, which is falsy → falls into the 0/falsy branch
      // This matches the WS gateway behavior
      const fact: Record<string, any> = { collection_uid: "abc" };
      service.enforceWriteAccess(fact, visibleCollections, defaultCollectionId);
      expect(fact.collection_uid).toBe(0);
    });

    // --- Mutation in-place ---

    it("should mutate the fact object in-place (not return a new object)", () => {
      const fact: Record<string, any> = { collection_uid: null };
      service.enforceWriteAccess(fact, visibleCollections, defaultCollectionId);
      // The original object should be mutated
      expect(fact.collection_uid).toBe(500001);
    });

    // --- Batch simulation ---

    it("should work correctly when called per-fact in a batch", () => {
      const facts = [
        { collection_uid: null },
        { collection_uid: 500002 },
        { collection_uid: 0 },
      ];

      for (const fact of facts) {
        service.enforceWriteAccess(
          fact,
          visibleCollections,
          defaultCollectionId,
        );
      }

      expect(facts[0].collection_uid).toBe(500001); // auto-filled
      expect(facts[1].collection_uid).toBe(500002); // kept
      expect(facts[2].collection_uid).toBe(0); // globally visible
    });

    it("should reject batch fact with unauthorized collection", () => {
      const facts = [
        { collection_uid: 500001 },
        { collection_uid: 888888 }, // unauthorized
        { collection_uid: 500002 },
      ];

      expect(() => {
        for (const fact of facts) {
          service.enforceWriteAccess(
            fact,
            visibleCollections,
            defaultCollectionId,
          );
        }
      }).toThrow(ForbiddenException);
    });
  });

  // First coverage for resolveForJwt (previously untested); added with the
  // personUid threading (#1019).
  describe("resolveForJwt", () => {
    const makeService = (
      userSettings: Record<string, unknown>,
      publicCollections: number[] = [1],
    ) => {
      const shutterClient = {
        getUserSettings: jest.fn().mockResolvedValue(userSettings),
      };
      const archivistClient = {
        getPublicCollectionUids: jest.fn().mockResolvedValue(publicCollections),
      };
      return new CollectionScopeService(
        shutterClient as any,
        archivistClient as any,
      );
    };

    it("unions default collection with public collections", async () => {
      const svc = makeService(
        {
          default_collection_id: 500001,
          active_environment_id: "env-1",
          person_uid: null,
        },
        [1, 2],
      );

      const result = await svc.resolveForJwt("jwt");

      expect(result.visibleCollections).toEqual([500001, 1, 2]);
      expect(result.defaultCollectionId).toBe(500001);
      expect(result.ownedCollections).toEqual([500001]);
      expect(result.activeEnvironmentId).toBe("env-1");
    });

    it("adds the collections the user owns (#1288)", async () => {
      const svc = makeService(
        {
          default_collection_id: 500001,
          active_environment_id: "env-1",
          owned_collection_ids: [500001, 600001],
        },
        [1],
      );

      const result = await svc.resolveForJwt("jwt");

      expect(result.ownedCollections).toEqual([500001, 600001]);
      expect(result.visibleCollections).toEqual([500001, 600001, 1]);
    });

    it("returns personUid when user settings carry person_uid (#1019)", async () => {
      const svc = makeService({
        default_collection_id: 500001,
        active_environment_id: "env-1",
        person_uid: 1000000081,
      });

      const result = await svc.resolveForJwt("jwt");

      expect(result.personUid).toBe(1000000081);
    });

    it("normalizes a numeric-string person_uid to a number", async () => {
      const svc = makeService({
        default_collection_id: 500001,
        active_environment_id: "env-1",
        person_uid: "1000000081",
      });

      const result = await svc.resolveForJwt("jwt");

      expect(result.personUid).toBe(1000000081);
    });

    it("returns null personUid when unset or absent", async () => {
      const withNull = makeService({
        default_collection_id: 500001,
        active_environment_id: "env-1",
        person_uid: null,
      });
      const withAbsent = makeService({
        default_collection_id: 500001,
        active_environment_id: "env-1",
      });

      expect((await withNull.resolveForJwt("jwt")).personUid).toBeNull();
      expect((await withAbsent.resolveForJwt("jwt")).personUid).toBeNull();
    });

    it("throws ForbiddenException when no collections are visible", async () => {
      const svc = makeService(
        {
          default_collection_id: null,
          active_environment_id: null,
          person_uid: null,
        },
        [],
      );

      await expect(svc.resolveForJwt("jwt")).rejects.toThrow(
        ForbiddenException,
      );
    });
  });
});

describe("markCollections (#1312)", () => {
  const list = [
    { uid: 10, name: "Own default", writable: true, isPublic: false },
    { uid: 22, name: "Owned", writable: true, isPublic: false },
    { uid: "33", name: "Library", writable: false, isPublic: true },
  ];

  it("marks the caller's own collections and their default", () => {
    expect(
      markCollections(list, {
        defaultCollectionId: 10,
        ownedCollections: [10, 22],
      }).map((c) => [c.uid, c.isOwned, c.isDefault]),
    ).toEqual([
      [10, true, true],
      [22, true, false],
      ["33", false, false],
    ]);
  });

  it("keeps Archivist's own marks", () => {
    const [, , library] = markCollections(list, {
      defaultCollectionId: 10,
      ownedCollections: [10],
    });

    expect(library).toEqual({
      uid: "33",
      name: "Library",
      writable: false,
      isPublic: true,
      isOwned: false,
      isDefault: false,
    });
  });

  it("compares uids as numbers", () => {
    expect(
      markCollections(list, {
        defaultCollectionId: "33" as any,
        ownedCollections: ["33" as any],
      })[2],
    ).toMatchObject({ isOwned: true, isDefault: true });
  });

  it("marks nothing as the default when the session has none", () => {
    expect(
      markCollections(list, { ownedCollections: [22] }).map((c) => [
        c.isOwned,
        c.isDefault,
      ]),
    ).toEqual([
      [false, false],
      [true, false],
      [false, false],
    ]);
  });

  it("passes an answer that isn't a list through", () => {
    const answer = { success: false, error: "down" };

    expect(markCollections(answer, { defaultCollectionId: 10 })).toBe(answer);
  });
});

describe("toDeleteScope (#1045)", () => {
  it("makes the default collection writable, and names it", () => {
    expect(
      toDeleteScope({
        visibleCollections: [11, 22, 33],
        defaultCollectionId: 11,
        isAdmin: false,
      }),
    ).toEqual({
      visibleCollections: [11, 22, 33],
      writableCollections: [11],
      defaultCollectionId: 11,
      isAdmin: false,
    });
  });

  it("makes owned collections writable too, once visible (#1288)", () => {
    const scope = toDeleteScope({
      visibleCollections: [11, 22, 33, 44],
      defaultCollectionId: 11,
      ownedCollections: [11, 44, 55],
    });
    expect(scope.writableCollections).toEqual([11, 44]);
    expect(scope.defaultCollectionId).toBe(11);
  });

  it("gives no writable collection without a default", () => {
    expect(
      toDeleteScope({ visibleCollections: [22], defaultCollectionId: null })
        .writableCollections,
    ).toEqual([]);
  });

  it("treats only an explicit true as admin", () => {
    expect(toDeleteScope({ isAdmin: true }).isAdmin).toBe(true);
    expect(toDeleteScope({ isAdmin: undefined }).isAdmin).toBe(false);
    expect(toDeleteScope({ isAdmin: "true" as any }).isAdmin).toBe(false);
  });

  it("normalizes collection UIDs to numbers", () => {
    expect(
      toDeleteScope({
        visibleCollections: ["11" as any, 22],
        defaultCollectionId: "11" as any,
      }),
    ).toMatchObject({
      visibleCollections: [11, 22],
      writableCollections: [11],
    });
  });
});

describe("describeFactCreate (#1102)", () => {
  const session = { username: "hugo", defaultCollectionId: 500 };

  it("stamps the session's username over whatever the client sent", () => {
    const fact: Record<string, any> = { author: "anonymous" };
    describeFactCreate(fact, session);
    expect(fact.author).toBe("hugo");
  });

  it("refuses a session without a username", () => {
    expect(() =>
      describeFactCreate({}, { username: undefined, defaultCollectionId: 500 }),
    ).toThrow(FactCreateRefusal);
  });

  it.each([undefined, null, ""])(
    "fills an absent collection (%j) with the caller's default",
    (collection_uid) => {
      const fact: Record<string, any> = { collection_uid };
      describeFactCreate(fact, session);
      expect(fact.collection_uid).toBe(500);
    },
  );

  it("keeps an explicit collection, including 0, for Archivist to decide", () => {
    for (const [given, stored] of [
      ["600", 600],
      [0, 0],
    ] as const) {
      const fact: Record<string, any> = { collection_uid: given };
      describeFactCreate(fact, session);
      expect(fact.collection_uid).toBe(stored);
    }
  });

  it("refuses a collection that is not a number; it used to become global", () => {
    expect(() =>
      describeFactCreate({ collection_uid: "abc" }, session),
    ).toThrow("collection_uid must be a collection UID");
  });

  it("drops the client's collection name and any scope it claims", () => {
    const fact: Record<string, any> = {
      collection_name: "Everyone's Facts",
      callerScope: {},
      deleteScope: {},
    };
    describeFactCreate(fact, session);
    expect(fact).not.toHaveProperty("collection_name");
    expect(fact).not.toHaveProperty("callerScope");
    expect(fact).not.toHaveProperty("deleteScope");
  });

  it("answers REST refusals as 401 and 400", () => {
    expect(() => describeFactCreateForRest({}, { username: "" })).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      describeFactCreateForRest({ collection_uid: "x" }, session),
    ).toThrow(BadRequestException);
  });

  it("answers Archivist's create denial as 403", () => {
    expect(() => rethrowDenial(new Error(CREATE_DENIED_MESSAGE))).toThrow(
      ForbiddenException,
    );
  });
});
