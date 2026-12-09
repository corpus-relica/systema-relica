import { ADMIN_REQUIRED_MESSAGE } from "@relica/websocket-contracts";
import { MethodHandlers } from "../handlers/method.handlers";

/**
 * #1326: only an admin may define, update or remove a method, or preview
 * doing so. Archivist checks the caller description Portal sends, before
 * anything is checked or written. #1327: every write goes through the
 * authoring gate with a preview's key.
 */
describe("method author routes (#1326, #1327)", () => {
  const gate = {
    previewDefine: jest.fn().mockResolvedValue({ op: "define" }),
    previewUpdate: jest.fn().mockResolvedValue({ op: "update" }),
    previewRemove: jest.fn().mockResolvedValue({ op: "remove" }),
    define: jest.fn().mockResolvedValue({ outcome: "written" }),
    update: jest.fn().mockResolvedValue({ outcome: "written" }),
    remove: jest.fn().mockResolvedValue({ outcome: "written" }),
  };
  const handlers = new MethodHandlers({} as any, gate as any, {} as any);
  const scope = (isAdmin: boolean) => ({
    visibleCollections: ["500", "1049"],
    writableCollections: ["500"],
    defaultCollectionId: "500",
    isAdmin,
  });
  const define = {
    name: "fx_noop",
    kindUid: "730044",
    params: [],
    dsl: "return $self",
  };
  const defineInput = {
    ...define,
    returns: undefined,
    description: undefined,
    isStatic: undefined,
  };
  const update = { methodEntityUid: "9", dsl: "return $self" };
  const updateInput = {
    dsl: "return $self",
    params: undefined,
    returns: undefined,
    description: undefined,
  };
  const calls = (isAdmin: boolean) =>
    [
      [
        "preview a define",
        () =>
          handlers.handleMethodPreviewDefine(
            { ...define, callerScope: scope(isAdmin) },
            {} as any,
          ),
      ],
      [
        "define",
        () =>
          handlers.handleMethodDefine(
            { ...define, callerScope: scope(isAdmin), key: "k" },
            {} as any,
          ),
      ],
      [
        "preview an update",
        () =>
          handlers.handleMethodPreviewUpdate(
            { ...update, callerScope: scope(isAdmin) },
            {} as any,
          ),
      ],
      [
        "update",
        () =>
          handlers.handleMethodUpdateDefinition(
            { ...update, callerScope: scope(isAdmin), key: "k" },
            {} as any,
          ),
      ],
      [
        "preview a remove",
        () =>
          handlers.handleMethodPreviewRemove(
            { methodEntityUid: "9", deleteScope: scope(isAdmin) },
            {} as any,
          ),
      ],
      [
        "remove",
        () =>
          handlers.handleMethodRemoveDefinition(
            { methodEntityUid: "9", deleteScope: scope(isAdmin), key: "k" },
            {} as any,
          ),
      ],
    ] as const;
  const nothingCalled = () => {
    for (const fn of Object.values(gate)) expect(fn).not.toHaveBeenCalled();
  };

  beforeEach(() => jest.clearAllMocks());

  it.each(calls(false))("a non-admin can't %s", async (_, call) => {
    await expect(call()).rejects.toThrow(ADMIN_REQUIRED_MESSAGE);
    nothingCalled();
  });

  it.each([
    ["a define", () => handlers.handleMethodDefine(define, {} as any)],
    [
      "an update",
      () => handlers.handleMethodUpdateDefinition(update, {} as any),
    ],
    [
      "a remove",
      () =>
        handlers.handleMethodRemoveDefinition(
          { methodEntityUid: "9" },
          {} as any,
        ),
    ],
    ["a preview", () => handlers.handleMethodPreviewDefine(define, {} as any)],
  ])("refuses %s without a caller description", async (_, call) => {
    await expect(call()).rejects.toThrow(/is required/);
    nothingCalled();
  });

  it.each([
    [
      "define",
      () =>
        handlers.handleMethodDefine(
          { ...define, callerScope: scope(true) },
          {} as any,
        ),
    ],
    [
      "update",
      () =>
        handlers.handleMethodUpdateDefinition(
          { ...update, callerScope: scope(true) },
          {} as any,
        ),
    ],
    [
      "remove",
      () =>
        handlers.handleMethodRemoveDefinition(
          { methodEntityUid: "9", deleteScope: scope(true) },
          {} as any,
        ),
    ],
  ])(
    "an admin's %s without a key is refused, naming the field",
    async (_, call) => {
      await expect(call()).rejects.toThrow(/payload: key:/);
      nothingCalled();
    },
  );

  describe("an admin", () => {
    it("previews and defines with the key, passing only the method's fields", async () => {
      for (const [, call] of calls(true)) await call();
      expect(gate.previewDefine).toHaveBeenCalledWith(defineInput);
      expect(gate.define).toHaveBeenCalledWith(defineInput, "k");
      expect(gate.previewUpdate).toHaveBeenCalledWith("9", updateInput);
      expect(gate.update).toHaveBeenCalledWith("9", updateInput, "k");
      expect(gate.previewRemove).toHaveBeenCalledWith("9");
    });

    it("removes one under the delete scope's own rules", async () => {
      await handlers.handleMethodRemoveDefinition(
        { methodEntityUid: "9", deleteScope: scope(true), key: "k" },
        {} as any,
      );
      expect(gate.remove).toHaveBeenCalledWith("9", scope(true), "k");
    });

    it("answers what the gate answers", async () => {
      expect(
        await handlers.handleMethodDefine(
          { ...define, callerScope: scope(true), key: "k" },
          {} as any,
        ),
      ).toEqual({ outcome: "written" });
    });
  });
});
