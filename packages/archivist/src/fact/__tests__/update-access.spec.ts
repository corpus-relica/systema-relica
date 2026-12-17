import { DeleteScope } from "@relica/websocket-contracts";
import {
  classifyUpdateAccess,
  columnsToWrite,
  movesCollection,
} from "../update-access";

/**
 * #1051: a fact update is decided by the fact's STORED collection, with the
 * delete rule, and a move must also be allowed into the target collection.
 *
 * Own collection 500 is writable; public collection 600 is visible only;
 * collection 700 is unseen.
 */
const OWN = "500";
const OTHER_OWN = "510";
const PUBLIC = "600";
const HIDDEN = "700";

const userScope: DeleteScope = {
  visibleCollections: [OWN, OTHER_OWN, PUBLIC],
  writableCollections: [OWN, OTHER_OWN],
  isAdmin: false,
};
const adminScope: DeleteScope = { ...userScope, isAdmin: true };

/** A stored row as pg returns it: UIDs are text, no collection is NULL. */
const stored = (collection_uid: unknown) => ({
  fact_uid: "2000000001",
  lh_object_uid: "1000000001",
  rel_type_uid: "1225",
  rh_object_uid: "730044",
  full_definition: "",
  collection_uid,
  collection_name: "",
  updated_at: "2026-10-21",
});

const edit = { full_definition: "a new definition" };

describe("classifyUpdateAccess: the stored collection (#1051)", () => {
  it("lets a user edit facts in the collections they may write", () => {
    for (const collection of [OWN, OTHER_OWN]) {
      expect(classifyUpdateAccess(stored(collection), edit, userScope)).toBe(
        "allowed",
      );
    }
  });

  it("refuses a user a global fact", () => {
    for (const collection of [null, undefined]) {
      expect(classifyUpdateAccess(stored(collection), edit, userScope)).toBe(
        "forbidden",
      );
    }
  });

  it("refuses a user a fact in a collection they can only read", () => {
    expect(classifyUpdateAccess(stored(PUBLIC), edit, userScope)).toBe(
      "forbidden",
    );
  });

  it("lets an admin edit what they can see, and global facts", () => {
    for (const collection of [OWN, PUBLIC, null]) {
      expect(classifyUpdateAccess(stored(collection), edit, adminScope)).toBe(
        "allowed",
      );
    }
  });

  it("answers unseen for a collection the caller can't see, admins too", () => {
    expect(classifyUpdateAccess(stored(HIDDEN), edit, userScope)).toBe(
      "unseen",
    );
    expect(classifyUpdateAccess(stored(HIDDEN), edit, adminScope)).toBe(
      "unseen",
    );
  });

  it("allows anything for an internal (null) scope", () => {
    expect(classifyUpdateAccess(stored(HIDDEN), edit, null)).toBe("allowed");
    expect(
      classifyUpdateAccess(stored(HIDDEN), { collection_uid: null }, null),
    ).toBe("allowed");
  });
});

describe("classifyUpdateAccess: moving a fact (#1051)", () => {
  const move = (collection_uid: unknown) => ({ collection_uid });

  it("lets a user move a fact between collections they may write", () => {
    expect(classifyUpdateAccess(stored(OWN), move(OTHER_OWN), userScope)).toBe(
      "allowed",
    );
  });

  it("refuses a user a move into global, however it is sent", () => {
    for (const target of [0, "0", null, ""]) {
      expect(classifyUpdateAccess(stored(OWN), move(target), userScope)).toBe(
        "forbidden",
      );
    }
  });

  it("refuses a move into a collection the caller can only read or can't see", () => {
    expect(classifyUpdateAccess(stored(OWN), move(PUBLIC), userScope)).toBe(
      "forbidden",
    );
    expect(classifyUpdateAccess(stored(OWN), move(HIDDEN), userScope)).toBe(
      "forbidden",
    );
    expect(classifyUpdateAccess(stored(OWN), move(HIDDEN), adminScope)).toBe(
      "forbidden",
    );
  });

  it("lets an admin make a fact global, or move it anywhere they can see", () => {
    expect(classifyUpdateAccess(stored(OWN), move(null), adminScope)).toBe(
      "allowed",
    );
    expect(classifyUpdateAccess(stored(null), move(PUBLIC), adminScope)).toBe(
      "allowed",
    );
  });

  it("never reads 0 as global: it is no collection, for anyone (#30)", () => {
    for (const target of [0, "0"]) {
      expect(classifyUpdateAccess(stored(OWN), move(target), adminScope)).toBe(
        "forbidden",
      );
      expect(classifyUpdateAccess(stored(OWN), move(target), null)).toBe(
        "forbidden",
      );
    }
  });

  it("refuses a target that isn't a collection UID", () => {
    for (const target of ["abc", -5, 1.5]) {
      expect(classifyUpdateAccess(stored(OWN), move(target), adminScope)).toBe(
        "forbidden",
      );
    }
  });

  it("decides on the stored collection before the target", () => {
    expect(classifyUpdateAccess(stored(PUBLIC), move(OWN), userScope)).toBe(
      "forbidden",
    );
    expect(classifyUpdateAccess(stored(HIDDEN), move(OWN), userScope)).toBe(
      "unseen",
    );
  });

  it("treats naming the stored collection again as no move", () => {
    expect(movesCollection(stored(OWN), move(OWN))).toBe(false);
    expect(movesCollection(stored(null), move(null))).toBe(false);
    expect(movesCollection(stored(undefined), move(null))).toBe(false);
    expect(movesCollection(stored(OWN), {})).toBe(false);
    // a round trip sends the stored collection back: no target check
    expect(classifyUpdateAccess(stored(OWN), move(OWN), userScope)).toBe(
      "allowed",
    );
  });
});

describe("columnsToWrite (#1051)", () => {
  it("keeps only the stored row's real columns", () => {
    expect(
      columnsToWrite(stored(OWN), {
        full_definition: "x",
        userId: 36,
        clientId: "abc",
        "collection_uid = 5, author": "me",
      }),
    ).toEqual({ full_definition: "x" });
  });

  it("never sets the key, the timestamp or the collection name", () => {
    expect(
      columnsToWrite(stored(OWN), {
        fact_uid: "1",
        updated_at: "now",
        collection_name: "Somebody's Facts",
      }),
    ).toEqual({});
  });

  it("writes collection_uid only on a move, global as NULL", () => {
    expect(columnsToWrite(stored(OWN), { collection_uid: OWN })).toEqual({});
    expect(columnsToWrite(stored(OWN), { collection_uid: OTHER_OWN })).toEqual({
      collection_uid: OTHER_OWN,
    });
    expect(columnsToWrite(stored(OWN), { collection_uid: null })).toEqual({
      collection_uid: null,
    });
  });
});
