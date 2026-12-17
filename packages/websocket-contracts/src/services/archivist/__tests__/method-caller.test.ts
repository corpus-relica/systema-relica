import {
  MethodCommitScriptInputSchema,
  MethodCommitScriptPayloadSchema,
  MethodDryRunScriptInputSchema,
  MethodDryRunScriptPayloadSchema,
  MethodInvokeRequestSchema,
} from "../method";
import {
  LibraryEditCommitClientPayloadSchema,
  LibraryEditCommitPayloadSchema,
  LibraryEditPreviewClientPayloadSchema,
  LibraryEditPreviewPayloadSchema,
} from "../library-edits";

/**
 * #1454: who called a method travels from Portal to Archivist as `author`
 * (the session's username) and `authorUid` (its person UID); what a client
 * sends Portal never carries them.
 */
describe("method caller fields (#1454)", () => {
  const scope = {
    visibleCollections: ["1000000500"],
    writableCollections: ["1000000500"],
    isAdmin: false,
  };
  const steps = [
    { target: "1000000001", method: "rename", args: { name: "x" } },
  ];
  const edit = { kind: "rename", uid: "730044", name: "physical object" };
  const caller = { author: "benson", authorUid: "1000006983" };

  it("the payloads Portal sends Archivist carry author and authorUid: invoke, script dry run, script commit and library edit", () => {
    const invoke = (payload: Record<string, unknown>) =>
      MethodInvokeRequestSchema.safeParse({
        id: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
        type: "request",
        service: "archivist",
        action: "method:invoke",
        payload: { entityUid: "1", methodName: "rename", ...payload },
      });
    const parsed: Array<[string, any]> = [
      ["invoke", invoke(caller)],
      [
        "script dry run",
        MethodDryRunScriptPayloadSchema.safeParse({
          steps,
          visibleCollections: ["1"],
          ...caller,
        }),
      ],
      [
        "script commit",
        MethodCommitScriptPayloadSchema.safeParse({
          steps,
          visibleCollections: ["1"],
          key: "k",
          ...caller,
        }),
      ],
      [
        "library preview",
        LibraryEditPreviewPayloadSchema.safeParse({
          edit,
          callerScope: scope,
          ...caller,
        }),
      ],
      [
        "library commit",
        LibraryEditCommitPayloadSchema.safeParse({
          edit,
          callerScope: scope,
          key: "k",
          ...caller,
        }),
      ],
    ];
    for (const [name, result] of parsed) {
      expect([name, result.success]).toEqual([name, true]);
      const data = name === "invoke" ? result.data.payload : result.data;
      expect([name, data.author, data.authorUid]).toEqual([
        name,
        "benson",
        "1000006983",
      ]);
    }

    // a null person UID, and none, are both fine
    const nullUid = MethodDryRunScriptPayloadSchema.parse({
      steps,
      visibleCollections: ["1"],
      author: "benson",
      authorUid: null,
    });
    expect(nullUid.authorUid).toBeNull();
    expect(
      MethodDryRunScriptPayloadSchema.parse({
        steps,
        visibleCollections: ["1"],
        author: "benson",
      }).author,
    ).toBe("benson");
    // an empty author is refused
    expect(
      MethodDryRunScriptPayloadSchema.safeParse({
        steps,
        visibleCollections: ["1"],
        author: "",
      }).success,
    ).toBe(false);
    expect(invoke({ author: "" }).success).toBe(false);
  });

  it("the inputs a client sends Portal strip an author it claims", () => {
    const claims = { author: "someone-else", authorUid: "1" };
    const inputs: Array<[string, any]> = [
      [
        "script dry run",
        MethodDryRunScriptInputSchema.parse({ steps, ...claims }),
      ],
      [
        "script commit",
        MethodCommitScriptInputSchema.parse({ steps, key: "k", ...claims }),
      ],
      [
        "library preview",
        LibraryEditPreviewClientPayloadSchema.parse({ edit, ...claims }),
      ],
      [
        "library commit",
        LibraryEditCommitClientPayloadSchema.parse({
          edit,
          key: "k",
          ...claims,
        }),
      ],
    ];
    for (const [name, data] of inputs) {
      expect([name, "author" in data, "authorUid" in data]).toEqual([
        name,
        false,
        false,
      ]);
    }
  });
});
