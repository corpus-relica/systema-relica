import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
  UnprocessableEntityException,
} from "@nestjs/common";
import {
  CREATE_DENIED_MESSAGE,
  unavailableMessage,
} from "@relica/websocket-contracts";
import {
  CollectionScopeService,
  describeFactCreate,
  describeFactCreateForRest,
  describeFactUpdate,
  FactCreateRefusal,
  markCollections,
  rethrowDenial,
  toDeleteScope,
} from "./collection-scope.service";

describe("CollectionScopeService", () => {
  // First coverage for resolveForJwt (previously untested); added with the
  // personUid threading (#1019).
  describe("resolveForJwt", () => {
    const makeService = (
      userSettings: Record<string, unknown>,
      publicCollections: unknown[] = ["1"],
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
          default_collection_id: "500001",
          active_environment_id: "env-1",
          person_uid: null,
        },
        ["1", "2"],
      );

      const result = await svc.resolveForJwt("jwt");

      expect(result.visibleCollections).toEqual(["500001", "1", "2"]);
      expect(result.defaultCollectionId).toBe("500001");
      expect(result.ownedCollections).toEqual(["500001"]);
      expect(result.activeEnvironmentId).toBe("env-1");
    });

    it("adds the collections the user owns (#1288)", async () => {
      const svc = makeService(
        {
          default_collection_id: "500001",
          active_environment_id: "env-1",
          owned_collection_ids: ["500001", "600001"],
        },
        ["1"],
      );

      const result = await svc.resolveForJwt("jwt");

      expect(result.ownedCollections).toEqual(["500001", "600001"]);
      expect(result.visibleCollections).toEqual(["500001", "600001", "1"]);
    });

    it("returns personUid when user settings carry person_uid (#1019)", async () => {
      const svc = makeService({
        default_collection_id: "500001",
        active_environment_id: "env-1",
        person_uid: "1000000081",
      });

      const result = await svc.resolveForJwt("jwt");

      expect(result.personUid).toBe("1000000081");
    });

    it("keeps UIDs as text and drops numbers, never converting (#32)", async () => {
      // Shutter (#29) and Archivist (#30) answer text; a number is no UID.
      const svc = makeService(
        {
          default_collection_id: 500001,
          active_environment_id: "env-1",
          person_uid: 1000000081,
          owned_collection_ids: ["600001", 700001],
        },
        ["1", 2],
      );

      const result = await svc.resolveForJwt("jwt");

      expect(result.defaultCollectionId).toBeNull();
      expect(result.personUid).toBeNull();
      expect(result.ownedCollections).toEqual(["600001"]);
      expect(result.visibleCollections).toEqual(["600001", "1"]);
    });

    it("returns null personUid when unset or absent", async () => {
      const withNull = makeService({
        default_collection_id: "500001",
        active_environment_id: "env-1",
        person_uid: null,
      });
      const withAbsent = makeService({
        default_collection_id: "500001",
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
    { uid: "10", name: "Own default", writable: true, isPublic: false },
    { uid: "22", name: "Owned", writable: true, isPublic: false },
    { uid: "33", name: "Library", writable: false, isPublic: true },
  ];

  it("marks the caller's own collections and their default", () => {
    expect(
      markCollections(list, {
        defaultCollectionId: "10",
        ownedCollections: ["10", "22"],
      }).map((c) => [c.uid, c.isOwned, c.isDefault]),
    ).toEqual([
      ["10", true, true],
      ["22", true, false],
      ["33", false, false],
    ]);
  });

  it("keeps Archivist's own marks", () => {
    const [, , library] = markCollections(list, {
      defaultCollectionId: "10",
      ownedCollections: ["10"],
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

  it("compares uids as text: a number never matches (#32)", () => {
    const withNumber = [{ uid: 10 as unknown, name: "Stale" }, ...list];
    expect(
      markCollections(withNumber, {
        defaultCollectionId: "10",
        ownedCollections: ["10"],
      })[0],
    ).toMatchObject({ isOwned: false, isDefault: false });
  });

  it("marks nothing as the default when the session has none", () => {
    expect(
      markCollections(list, { ownedCollections: ["22"] }).map((c) => [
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

    expect(markCollections(answer, { defaultCollectionId: "10" })).toBe(answer);
  });
});

describe("toDeleteScope (#1045)", () => {
  it("makes the default collection writable, and names it", () => {
    expect(
      toDeleteScope({
        visibleCollections: ["11", "22", "33"],
        defaultCollectionId: "11",
        isAdmin: false,
      }),
    ).toEqual({
      visibleCollections: ["11", "22", "33"],
      writableCollections: ["11"],
      defaultCollectionId: "11",
      isAdmin: false,
    });
  });

  it("makes owned collections writable too, once visible (#1288)", () => {
    const scope = toDeleteScope({
      visibleCollections: ["11", "22", "33", "44"],
      defaultCollectionId: "11",
      ownedCollections: ["11", "44", "55"],
    });
    expect(scope.writableCollections).toEqual(["11", "44"]);
    expect(scope.defaultCollectionId).toBe("11");
  });

  it("gives no writable collection without a default", () => {
    expect(
      toDeleteScope({ visibleCollections: ["22"], defaultCollectionId: null })
        .writableCollections,
    ).toEqual([]);
  });

  it("treats only an explicit true as admin", () => {
    expect(toDeleteScope({ isAdmin: true }).isAdmin).toBe(true);
    expect(toDeleteScope({ isAdmin: undefined }).isAdmin).toBe(false);
    expect(toDeleteScope({ isAdmin: "true" as any }).isAdmin).toBe(false);
  });

  it("keeps UID text and drops numbers, never converting (#32)", () => {
    // A scope of numbers matches nothing in Archivist, which compares text:
    // every write would be denied and every read empty, with no error.
    expect(
      toDeleteScope({
        visibleCollections: ["11", 22, "#34E-1"],
        defaultCollectionId: 11,
        ownedCollections: [22, "11"],
      }),
    ).toEqual({
      visibleCollections: ["11", "#34E-1"],
      writableCollections: ["11"],
      defaultCollectionId: null,
      isAdmin: false,
    });
  });
});

describe("describeFactCreate (#1102)", () => {
  const session = { username: "hugo", defaultCollectionId: "500" };

  it("stamps the session's username over whatever the client sent", () => {
    const fact: Record<string, any> = { author: "anonymous" };
    describeFactCreate(fact, session);
    expect(fact.author).toBe("hugo");
  });

  it("refuses a session without a username", () => {
    expect(() =>
      describeFactCreate(
        {},
        { username: undefined, defaultCollectionId: "500" },
      ),
    ).toThrow(FactCreateRefusal);
  });

  it.each([undefined, null, ""])(
    "fills an absent collection (%j) with the caller's default",
    (collection_uid) => {
      const fact: Record<string, any> = { collection_uid };
      describeFactCreate(fact, session);
      expect(fact.collection_uid).toBe("500");
    },
  );

  it("keeps an explicit collection UID as text, for Archivist to decide", () => {
    const fact: Record<string, any> = { collection_uid: "600" };
    describeFactCreate(fact, session);
    expect(fact.collection_uid).toBe("600");
  });

  it.each([0, "0", 600, "abc", "007"])(
    "refuses a collection that isn't UID text (%p): 0 no longer means global (#32)",
    (collection_uid) => {
      expect(() => describeFactCreate({ collection_uid }, session)).toThrow(
        "collection_uid must be a collection UID",
      );
    },
  );

  it("refuses to fill an absent collection when the session has no default (#32)", () => {
    expect(() =>
      describeFactCreate({}, { username: "hugo", defaultCollectionId: null }),
    ).toThrow("Your session has no default collection");
  });

  describe("global: true (#32)", () => {
    it("asks Archivist for a global fact: collection_uid null, marker gone", () => {
      const fact: Record<string, any> = { global: true };
      describeFactCreate(fact, session);
      expect(fact.collection_uid).toBeNull();
      expect(fact).not.toHaveProperty("global");
    });

    it("a null collection without the marker is the default, never global", () => {
      const fact: Record<string, any> = { collection_uid: null };
      describeFactCreate(fact, session);
      expect(fact.collection_uid).toBe("500");
    });

    it("global: false is an ordinary create", () => {
      const fact: Record<string, any> = { global: false };
      describeFactCreate(fact, session);
      expect(fact.collection_uid).toBe("500");
      expect(fact).not.toHaveProperty("global");
    });

    it("refuses a global fact that names a collection", () => {
      expect(() =>
        describeFactCreate({ global: true, collection_uid: "600" }, session),
      ).toThrow("A global fact has no collection");
    });

    it("refuses a marker that isn't true or false", () => {
      expect(() => describeFactCreate({ global: "yes" }, session)).toThrow(
        "global must be true or false",
      );
    });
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

  it("answers an unavailable thing as 422 with its message", () => {
    const refusal = (() => {
      try {
        return rethrowDenial(new Error(unavailableMessage("1000000001")));
      } catch (error) {
        return error;
      }
    })();
    expect(refusal).toBeInstanceOf(UnprocessableEntityException);
    expect((refusal as Error).message).toBe("1000000001 is unavailable");
  });

  it("passes on any other error unchanged", () => {
    const down = new Error("Archivist is unavailable");
    expect(() => rethrowDenial(down)).toThrow(down);
  });
});

describe("describeFactUpdate (#1051)", () => {
  it("drops the client's claims to a scope and the collection's name", () => {
    const fact: Record<string, any> = {
      fact_uid: "2000000001",
      full_definition: "x",
      collection_name: "Everyone's Facts",
      callerScope: { isAdmin: true },
      deleteScope: { isAdmin: true },
    };
    describeFactUpdate(fact);
    expect(fact).toEqual({ fact_uid: "2000000001", full_definition: "x" });
  });

  it("fills nothing in: an absent collection leaves the fact where it is", () => {
    const fact: Record<string, any> = { fact_uid: "2000000001" };
    describeFactUpdate(fact);
    expect(fact).not.toHaveProperty("collection_uid");
  });

  it("passes a collection on, for Archivist to judge as a move", () => {
    const fact: Record<string, any> = {
      fact_uid: "2000000001",
      collection_uid: "600",
    };
    describeFactUpdate(fact);
    expect(fact.collection_uid).toBe("600");
  });

  it("passes null on: making a fact global, admins only (#1051)", () => {
    const fact: Record<string, any> = {
      fact_uid: "2000000001",
      collection_uid: null,
    };
    describeFactUpdate(fact);
    expect(fact.collection_uid).toBeNull();
  });
});

// #32: a fact's UID columns are text. Portal checked only collection_uid,
// so a client's JSON number reached Archivist, whose text column stored it
// (the live check found a signup person stored as "1" this way). Both
// describers refuse one, naming the column; null and "" mean not given.
describe("the fact's UID columns are text (#32)", () => {
  const session = {
    username: "ada",
    defaultCollectionId: "500",
    personUid: "1000000081",
  };

  it.each([
    ["lh_object_uid", 1],
    ["rel_type_uid", 1225],
    ["rh_object_uid", 990010],
    ["uom_uid", 570039],
    ["lh_role_uid", "007"],
    ["rh_role_uid", "0"],
  ])("a create with %s %p is refused, naming it", (column, value) => {
    const fact: Record<string, any> = {
      lh_object_uid: "1",
      rel_type_uid: "1225",
      rh_object_uid: "990010",
      [column]: value,
    };
    expect(() => describeFactCreate(fact, session)).toThrow(
      new FactCreateRefusal(
        `${column} must be a UID: digits ("730000") or # and a number ("#34E-1")`,
        "badRequest",
      ),
    );
    expect(() => describeFactCreateForRest({ ...fact }, session)).toThrow(
      BadRequestException,
    );
  });

  it("takes text UIDs, a # number, and null or empty for a column not given", () => {
    const fact: Record<string, any> = {
      lh_object_uid: "1",
      rel_type_uid: "5025",
      rh_object_uid: "#34E-1",
      uom_uid: "570039",
      lh_role_uid: null,
      rh_role_uid: "",
    };
    expect(() => describeFactCreate(fact, session)).not.toThrow();
  });

  it("an update with a number in a UID column is refused", () => {
    expect(() =>
      describeFactUpdate({ fact_uid: 2000000001, full_definition: "x" }),
    ).toThrow(FactCreateRefusal);
    expect(() =>
      describeFactUpdate({ fact_uid: "2000000001", rh_object_uid: 730044 }),
    ).toThrow(/rh_object_uid must be a UID/);
    expect(() =>
      describeFactUpdate({ fact_uid: "2000000001", collection_uid: "0" }),
    ).toThrow(/collection_uid must be a UID/);
  });
});
