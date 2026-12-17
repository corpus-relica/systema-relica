import { canDeleteCollection, canEditCollection } from "../collectionRules";

describe("Collections page delete and edit rules (#1061, #1288, #1312)", () => {
  const user = { isAdmin: false, defaultCollectionId: "10" };
  const admin = { isAdmin: true, defaultCollectionId: "10" };

  const ownedPrivate = { uid: "22", isOwned: true, isPublic: false };
  const ownedPublic = { uid: "33", isOwned: true, isPublic: true };
  const library = { uid: "44", isOwned: false, isPublic: true };
  const ownDefault = { uid: "10", isOwned: true, isPublic: false };
  const system = { uid: "1049", isOwned: false, isPublic: true };

  it("lets a user delete a collection they own that isn't public", () => {
    expect(canDeleteCollection(ownedPrivate, user)).toBe(true);
  });

  it("offers a user no Delete on a public collection, even one they own", () => {
    expect(canDeleteCollection(ownedPublic, user)).toBe(false);
    expect(canDeleteCollection(library, user)).toBe(false);
  });

  it("lets an admin delete a public collection", () => {
    expect(canDeleteCollection(ownedPublic, admin)).toBe(true);
    expect(canDeleteCollection(library, admin)).toBe(true);
  });

  it("never offers Delete on the caller's default or a system collection", () => {
    for (const caller of [user, admin]) {
      expect(canDeleteCollection(ownDefault, caller)).toBe(false);
      expect(canDeleteCollection(system, caller)).toBe(false);
    }
  });

  it("compares uids as numbers", () => {
    expect(
      canDeleteCollection(
        { uid: "10", isOwned: true },
        { isAdmin: false, defaultCollectionId: "10" },
      ),
    ).toBe(false);
  });

  it("lets an owner edit a public collection they own (renaming loses nothing)", () => {
    expect(canEditCollection(ownedPublic, user)).toBe(true);
  });

  it("lets a user edit their default and what they own, nothing else", () => {
    expect(canEditCollection(ownDefault, user)).toBe(true);
    expect(canEditCollection(ownedPrivate, user)).toBe(true);
    expect(canEditCollection(library, user)).toBe(false);
  });

  it("lets an admin edit anything but a system collection", () => {
    expect(canEditCollection(library, admin)).toBe(true);
    expect(canEditCollection(system, admin)).toBe(false);
  });
});
