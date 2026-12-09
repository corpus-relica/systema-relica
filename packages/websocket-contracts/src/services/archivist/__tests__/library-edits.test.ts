import {
  LibraryEditActions,
  LibraryEditCommitClientPayloadSchema,
  LibraryEditCommitPayloadSchema,
  LibraryEditPreviewClientPayloadSchema,
  LibraryEditPreviewPayloadSchema,
  LibraryEditPreviewSchema,
  LibraryEditResultSchema,
  MAX_LIBRARY_NAME,
} from "../library-edits";

const callerScope = {
  visibleCollections: ["1049"],
  writableCollections: [],
  isAdmin: true,
};

describe("library edits contract (#1340)", () => {
  it("names the actions", () => {
    expect(LibraryEditActions).toEqual({
      PREVIEW_EDIT: "library:preview-edit",
      COMMIT_EDIT: "library:commit-edit",
    });
  });

  it("takes the three edits", () => {
    for (const edit of [
      { kind: "rename", uid: "730044", name: " physical object " },
      { kind: "move", uid: "5", fromUid: "6", toUid: "7" },
      {
        kind: "move",
        uid: "5",
        fromUid: "6",
        toUid: "7",
        definition: "that is",
      },
      { kind: "reclassify", uid: "5", fromKindUid: "6", newKindUid: "7" },
    ]) {
      expect(
        LibraryEditPreviewPayloadSchema.safeParse({ edit, callerScope })
          .success,
      ).toBe(true);
    }
    const parsed = LibraryEditPreviewPayloadSchema.parse({
      edit: { kind: "rename", uid: "730044", name: " physical object " },
      callerScope,
    });
    expect(parsed.edit).toEqual({
      kind: "rename",
      uid: "730044",
      name: "physical object",
    });
  });

  it("refuses a malformed edit", () => {
    for (const edit of [
      { kind: "rename", uid: "730044", name: "  " },
      { kind: "rename", uid: "730044", name: "x".repeat(MAX_LIBRARY_NAME + 1) },
      { kind: "move", uid: "5", fromUid: "6" },
      { kind: "reclassify", uid: "5", fromKindUid: "6", newKindUid: -1 },
      { kind: "rename", uid: "730044", name: "x", extra: 1 },
      { kind: "delete", uid: "5" },
    ]) {
      expect(
        LibraryEditPreviewPayloadSchema.safeParse({ edit, callerScope })
          .success,
      ).toBe(false);
    }
  });

  it("takes the caller description on the wire, never from a client", () => {
    const edit = { kind: "rename", uid: "730044", name: "x" };
    expect(LibraryEditPreviewPayloadSchema.safeParse({ edit }).success).toBe(
      false,
    );
    expect(
      LibraryEditPreviewClientPayloadSchema.parse({ edit, callerScope }),
    ).toEqual({ edit });
    expect(
      LibraryEditCommitPayloadSchema.safeParse({ edit, callerScope }).success,
    ).toBe(false);
    expect(
      LibraryEditCommitClientPayloadSchema.parse({
        edit,
        key: "k",
        callerScope,
      }),
    ).toEqual({ edit, key: "k" });
  });

  it("describes previews and results", () => {
    expect(
      LibraryEditPreviewSchema.safeParse({
        edit: { kind: "rename", uid: "730044", name: "physical thing" },
        collection: null,
        wouldCreate: [],
        wouldDelete: [],
        renamed: { from: "physical object", to: "physical thing", facts: 103 },
        reasons: [],
        key: "abc",
      }).success,
    ).toBe(true);
    expect(
      LibraryEditResultSchema.safeParse({
        outcome: "refused",
        reason: "changed",
        message: "preview again",
      }).success,
    ).toBe(true);
    expect(
      LibraryEditResultSchema.safeParse({
        outcome: "written",
        created: [],
        deleted: ["2"],
      }).success,
    ).toBe(true);
  });
});
