import { canWriteFact, moveTargets } from "../factWriteRule";

/**
 * #1051: FactPanel shows its edit controls only where Archivist's update rule
 * would allow the change.
 */
const user = {
  isAdmin: false,
  defaultCollectionId: "500",
  ownedCollectionIds: ["510"],
};
const admin = { ...user, isAdmin: true };

describe("canWriteFact (#1051)", () => {
  it("lets a user change facts in their default and owned collections", () => {
    expect(canWriteFact({ collection_uid: "500" }, user)).toBe(true);
    expect(canWriteFact({ collection_uid: "510" }, user)).toBe(true);
  });

  it("refuses a user other collections and global facts", () => {
    for (const collection_uid of ["600", 0, null, undefined]) {
      expect(canWriteFact({ collection_uid }, user)).toBe(false);
    }
  });

  it("never takes a collection UID that isn't text as the user's (#33)", () => {
    // A number is no UID: it isn't converted, so 500 isn't the default "500".
    expect(canWriteFact({ collection_uid: 500 }, user)).toBe(false);
    expect(canWriteFact({ collection_uid: 510 }, user)).toBe(false);
  });

  it("refuses a user with no default a global fact", () => {
    expect(
      canWriteFact(
        { collection_uid: "0" },
        { ...user, defaultCollectionId: null },
      ),
    ).toBe(false);
  });

  it("lets an admin change any fact they see, global ones too", () => {
    for (const collection_uid of ["500", "600", 0, null]) {
      expect(canWriteFact({ collection_uid }, admin)).toBe(true);
    }
  });
});

describe("moveTargets (#1051)", () => {
  const collections = [
    { uid: "500", name: "Mine", writable: true },
    { uid: "600", name: "Library", writable: false },
    { uid: "700", name: "Unmarked" },
  ];

  it("offers only the collections Archivist marks writable", () => {
    expect(
      moveTargets(collections, user).collections.map((c) => c.uid),
    ).toEqual(["500"]);
  });

  it("offers making a fact global to admins only", () => {
    expect(moveTargets(collections, user).allowGlobal).toBe(false);
    expect(moveTargets(collections, admin).allowGlobal).toBe(true);
  });
});
