import {
  MethodActions,
  MethodCommitScriptInputSchema,
  MethodCommitScriptPayloadSchema,
  MethodCommitScriptResultSchema,
} from "../method";

describe("method:commit-script contract (#1276)", () => {
  const steps = [{ target: "990013", method: "create", args: { name: "Neo" } }];

  it("is a method action", () => {
    expect(MethodActions.COMMIT_SCRIPT).toBe("method:commit-script");
  });

  it("needs the key the dry run answered", () => {
    expect(MethodCommitScriptInputSchema.safeParse({ steps }).success).toBe(
      false,
    );
    expect(
      MethodCommitScriptInputSchema.safeParse({ steps, key: "abc" }).success,
    ).toBe(true);
    expect(
      MethodCommitScriptPayloadSchema.safeParse({
        steps,
        key: "abc",
        visibleCollections: ["500"],
        defaultCollectionId: "500",
      }).success,
    ).toBe(true);
  });

  it("answers committed, refused or uncertain", () => {
    const validation = { valid: true, validationErrors: [], checked: 1 };
    expect(
      MethodCommitScriptResultSchema.safeParse({
        outcome: "committed",
        steps: [
          {
            index: 0,
            target: "990013",
            method: "create",
            created: [{ fact_uid: "2000000001" }],
            deleted: [],
          },
        ],
        created: [{ fact_uid: "2000000001" }],
        deleted: [],
        validation,
      }).success,
    ).toBe(true);
    expect(
      MethodCommitScriptResultSchema.safeParse({
        outcome: "refused",
        reason: "changed",
        message: "Dry-run it again",
      }).success,
    ).toBe(true);
    expect(
      MethodCommitScriptResultSchema.safeParse({
        outcome: "refused",
        reason: "lost",
        message: "?",
      }).success,
    ).toBe(false);
    expect(
      MethodCommitScriptResultSchema.safeParse({
        outcome: "uncertain",
        message: "check the graph",
      }).success,
    ).toBe(true);
  });
});
