import {
  ADMIN_REQUIRED_MESSAGE,
  DefineMethodRequestSchema,
  RemoveMethodDefinitionRequestSchema,
  UpdateMethodDefinitionRequestSchema,
} from "../archivist";

// #1326: only admins may define, update or remove methods, so every author
// request carries the caller description Portal builds from the session.
describe("Method author requests (#1326)", () => {
  const callerScope = {
    visibleCollections: [10, 1049],
    writableCollections: [10],
    defaultCollectionId: 10,
    isAdmin: true,
  };
  const define = {
    name: "fx_noop",
    kindUid: 730044,
    params: [],
    dsl: "return $self",
  };

  it("requires the caller description on a define", () => {
    const payload = DefineMethodRequestSchema.shape.payload;
    expect(payload.safeParse(define).success).toBe(false);
    expect(payload.parse({ ...define, callerScope }).callerScope).toEqual(
      callerScope,
    );
  });

  it("requires the caller description on an update", () => {
    const payload = UpdateMethodDefinitionRequestSchema.shape.payload;
    expect(payload.safeParse({ methodEntityUid: 9, dsl: "x" }).success).toBe(
      false,
    );
    expect(
      payload.parse({ methodEntityUid: 9, dsl: "x", callerScope }).callerScope
        .isAdmin,
    ).toBe(true);
  });

  it("keeps the delete scope on a remove", () => {
    const payload = RemoveMethodDefinitionRequestSchema.shape.payload;
    expect(payload.safeParse({ methodEntityUid: 9 }).success).toBe(false);
    expect(
      payload.parse({ methodEntityUid: 9, deleteScope: callerScope })
        .deleteScope.isAdmin,
    ).toBe(true);
  });

  it("names the refusal the way Portal's admin routes do", () => {
    expect(ADMIN_REQUIRED_MESSAGE).toBe("Admin access required");
  });
});
