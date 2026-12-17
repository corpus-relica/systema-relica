import {
  CREATE_DENIED_MESSAGE,
  DeleteScope,
} from "@relica/websocket-contracts";
import { assertCreateAccess } from "../create-access";
import { classifyDeleteAccess } from "../delete-access";
import { libraryDenial, LibraryReadOnlyError } from "../library";
import { classifyUpdateAccess } from "../update-access";

/**
 * #1340: inside a method call (`libraryReadOnly`) the library — a collection
 * below 1,000,000,000, or a global fact — is read-only for everyone, admins
 * included. Outside one the rules are #1045's, unchanged.
 */
const LIBRARY = "1049";
const HIDDEN_LIBRARY = "100537";
const MINE = "1000006985";
const MARCS = "1000000000";

const admin: DeleteScope = {
  visibleCollections: [LIBRARY, MINE, MARCS],
  writableCollections: [MINE],
  defaultCollectionId: MINE,
  isAdmin: true,
};
const inMethod = (scope: DeleteScope): DeleteScope => ({
  ...scope,
  libraryReadOnly: true,
});
const user: DeleteScope = { ...admin, isAdmin: false };

describe("the library is read-only in a method call (#1340)", () => {
  it("keeps today's rules outside a method call", () => {
    expect(classifyDeleteAccess(LIBRARY, admin)).toBe("allowed");
    expect(classifyDeleteAccess(null, admin)).toBe("allowed");
    expect(classifyDeleteAccess(LIBRARY, user)).toBe("forbidden");
  });

  it("forbids the library and global facts to admins in a method call", () => {
    expect(classifyDeleteAccess(LIBRARY, inMethod(admin))).toBe("forbidden");
    expect(classifyDeleteAccess(null, inMethod(admin))).toBe("forbidden");
    expect(classifyDeleteAccess(undefined, inMethod(admin))).toBe("forbidden");
  });

  it("leaves a library collection the caller can't see unseen", () => {
    expect(classifyDeleteAccess(HIDDEN_LIBRARY, inMethod(admin))).toBe(
      "unseen",
    );
  });

  it("changes nothing outside the library", () => {
    expect(classifyDeleteAccess(MINE, inMethod(user))).toBe("allowed");
    expect(classifyDeleteAccess(MARCS, inMethod(admin))).toBe("allowed");
    expect(classifyDeleteAccess(MARCS, inMethod(user))).toBe("forbidden");
  });

  it("applies to updates and moves", () => {
    expect(
      classifyUpdateAccess({ collection_uid: LIBRARY }, {}, inMethod(admin)),
    ).toBe("forbidden");
    expect(
      classifyUpdateAccess(
        { collection_uid: MINE },
        { collection_uid: null },
        inMethod(admin),
      ),
    ).toBe("forbidden");
  });

  it("refuses a create into the library, saying why", () => {
    expect(() =>
      assertCreateAccess(
        [
          {
            collection_uid: LIBRARY,
            collection_name: "facts about concepts",
          } as any,
        ],
        inMethod(admin),
      ),
    ).toThrow(LibraryReadOnlyError);
    expect(() =>
      assertCreateAccess([{ collection_uid: MARCS }], inMethod(user)),
    ).toThrow(CREATE_DENIED_MESSAGE);
  });

  describe("libraryDenial", () => {
    const row = {
      collection_uid: "1049",
      collection_name: "facts about concepts",
    };

    it("names the collection in a method call", () => {
      expect(libraryDenial(row, inMethod(user), "Fact 7")?.message).toBe(
        'Fact 7 is in the library collection "facts about concepts": methods can\'t change the library. An admin changes it with the library actions.',
      );
    });

    it("is null outside a method call, outside the library, or unseen", () => {
      expect(libraryDenial(row, admin, "Fact 7")).toBeNull();
      expect(libraryDenial(row, null, "Fact 7")).toBeNull();
      expect(
        libraryDenial({ collection_uid: MINE }, inMethod(admin), "Fact 7"),
      ).toBeNull();
      expect(
        libraryDenial(
          { collection_uid: HIDDEN_LIBRARY },
          inMethod(admin),
          "Fact 7",
        ),
      ).toBeNull();
    });
  });
});
