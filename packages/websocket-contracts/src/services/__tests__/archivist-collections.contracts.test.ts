import {
  DeleteScopeSchema,
  EntityCollectionDeleteMessageSchema,
  EntityCollectionEmptyMessageSchema,
  isCallerDefault,
  MethodDryRunScriptPayloadSchema,
} from "../archivist";

describe("Caller description (#1288)", () => {
  const owner = {
    visibleCollections: ["10", "11", "12", "99"],
    writableCollections: ["10", "11", "12"],
    isAdmin: false,
  };

  it("tells the default apart from the other writable collections", () => {
    const scope = DeleteScopeSchema.parse({
      ...owner,
      defaultCollectionId: "10",
    });
    expect(isCallerDefault(scope, "10")).toBe(true);
    expect(isCallerDefault(scope, "11")).toBe(false);
    expect(isCallerDefault(scope, "99")).toBe(false);
  });

  it("treats every writable collection as the default when none is named", () => {
    const scope = DeleteScopeSchema.parse(owner);
    expect(isCallerDefault(scope, "10")).toBe(true);
    expect(isCallerDefault(scope, "12")).toBe(true);
    expect(isCallerDefault(scope, "99")).toBe(false);
  });

  it("compares the UIDs as text, # number UIDs included (#26)", () => {
    const scope = DeleteScopeSchema.parse({
      visibleCollections: ["#34E-1", "10"],
      writableCollections: ["#34E-1", "10"],
      isAdmin: false,
      defaultCollectionId: "#34E-1",
    });
    expect(isCallerDefault(scope, "#34E-1")).toBe(true);
    expect(isCallerDefault(scope, "10")).toBe(false);
  });

  it("has no default when the caller has none", () => {
    const scope = DeleteScopeSchema.parse({
      ...owner,
      defaultCollectionId: null,
    });
    expect(isCallerDefault(scope, "10")).toBe(false);
  });

  // Nothing confirms past a refusal since #1073: a confirmation is dropped.
  it("carries no confirmation on delete and empty, and the owned collections", () => {
    expect(
      EntityCollectionDeleteMessageSchema.parse({
        uid: "11",
        deleteScope: owner,
        confirmReferences: true,
      }),
    ).toEqual({ uid: "11", deleteScope: owner });
    expect(
      EntityCollectionEmptyMessageSchema.parse({
        uid: "11",
        callerScope: owner,
        confirmReferences: true,
      }),
    ).toEqual({ uid: "11", callerScope: owner });
    expect(
      MethodDryRunScriptPayloadSchema.parse({
        steps: [{ target: "1", method: "create" }],
        visibleCollections: ["10"],
        ownedCollections: ["11"],
      }).ownedCollections,
    ).toEqual(["11"]);
  });
});
