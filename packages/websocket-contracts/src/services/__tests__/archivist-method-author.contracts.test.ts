import {
  ADMIN_REQUIRED_MESSAGE,
  DefineMethodRequestSchema,
  MethodActions,
  MethodAuthorPreviewSchema,
  MethodAuthorResultSchema,
  MethodUpdateInputSchema,
  PreviewDefineMethodRequestSchema,
  PreviewRemoveMethodRequestSchema,
  PreviewUpdateMethodRequestSchema,
  RemoveMethodDefinitionRequestSchema,
  UpdateMethodDefinitionRequestSchema,
} from "../archivist";

// #1326: only admins may define, update or remove methods, so every author
// request carries the caller description Portal builds from the session.
describe("Method author requests (#1326)", () => {
  const callerScope = {
    visibleCollections: ["10", "1049"],
    writableCollections: ["10"],
    defaultCollectionId: "10",
    isAdmin: true,
  };
  const define = {
    name: "fx_noop",
    kindUid: "730044",
    params: [],
    dsl: "return $self",
  };

  it("requires the caller description on a define", () => {
    const payload = DefineMethodRequestSchema.shape.payload;
    expect(payload.safeParse({ ...define, key: "k" }).success).toBe(false);
    expect(
      payload.parse({ ...define, callerScope, key: "k" }).callerScope,
    ).toEqual(callerScope);
  });

  it("requires the caller description on an update", () => {
    const payload = UpdateMethodDefinitionRequestSchema.shape.payload;
    expect(
      payload.safeParse({ methodEntityUid: "9", dsl: "x", key: "k" }).success,
    ).toBe(false);
    expect(
      payload.parse({ methodEntityUid: "9", dsl: "x", callerScope, key: "k" })
        .callerScope.isAdmin,
    ).toBe(true);
  });

  it("keeps the delete scope on a remove", () => {
    const payload = RemoveMethodDefinitionRequestSchema.shape.payload;
    expect(payload.safeParse({ methodEntityUid: "9", key: "k" }).success).toBe(
      false,
    );
    expect(
      payload.parse({
        methodEntityUid: "9",
        deleteScope: callerScope,
        key: "k",
      }).deleteScope.isAdmin,
    ).toBe(true);
  });

  it("names the refusal the way Portal's admin routes do", () => {
    expect(ADMIN_REQUIRED_MESSAGE).toBe("Admin access required");
  });
});

// #1327: a write carries the key of the preview it was reviewed with.
describe("Checked method authoring (#1327)", () => {
  const callerScope = {
    visibleCollections: ["10"],
    writableCollections: ["10"],
    defaultCollectionId: "10",
    isAdmin: true,
  };
  const define = {
    name: "fx_noop",
    kindUid: "730044",
    params: [],
    dsl: "return $self",
  };

  it("refuses a define, update or remove without a key", () => {
    expect(
      DefineMethodRequestSchema.shape.payload.safeParse({
        ...define,
        callerScope,
      }).success,
    ).toBe(false);
    expect(
      UpdateMethodDefinitionRequestSchema.shape.payload.safeParse({
        methodEntityUid: "9",
        dsl: "x",
        callerScope,
      }).success,
    ).toBe(false);
    expect(
      RemoveMethodDefinitionRequestSchema.shape.payload.safeParse({
        methodEntityUid: "9",
        deleteScope: callerScope,
        key: "",
      }).success,
    ).toBe(false);
  });

  it("previews take what the write takes, without a key", () => {
    expect(
      PreviewDefineMethodRequestSchema.shape.payload.parse({
        ...define,
        callerScope,
      }).name,
    ).toBe("fx_noop");
    expect(
      PreviewUpdateMethodRequestSchema.shape.payload.parse({
        methodEntityUid: "9",
        description: "d",
        callerScope,
      }).methodEntityUid,
    ).toBe("9");
    expect(
      PreviewRemoveMethodRequestSchema.shape.payload.safeParse({
        methodEntityUid: "9",
        deleteScope: callerScope,
      }).success,
    ).toBe(true);
    expect(MethodActions.PREVIEW_DEFINE).toBe("method:preview-define");
  });

  it("an update can't rename, remount or change side", () => {
    expect(Object.keys(MethodUpdateInputSchema.shape).sort()).toEqual([
      "description",
      "dsl",
      "params",
      "returns",
    ]);
  });

  it("answers a preview with its reasons and, when nothing refuses, a key", () => {
    const preview = MethodAuthorPreviewSchema.parse({
      op: "define",
      name: "fx_noop",
      definition: { params: [], dsl: "return $self" },
      mounts: [{ kindUid: "730044", side: "individual" }],
      reasons: [],
      warnings: [],
      key: "abc",
    });
    expect(preview.key).toBe("abc");
  });

  it("answers a write by outcome", () => {
    for (const result of [
      {
        outcome: "written",
        op: "define",
        methodEntityUid: "1",
        name: "fx_noop",
        warnings: [],
      },
      {
        outcome: "refused",
        reason: "changed",
        message: "m",
        reasons: [],
      },
      { outcome: "uncertain", message: "m" },
    ])
      expect(MethodAuthorResultSchema.safeParse(result).success).toBe(true);
    expect(
      MethodAuthorResultSchema.safeParse({
        outcome: "refused",
        reason: "busy",
        message: "m",
        reasons: [],
      }).success,
    ).toBe(false);
  });
});
