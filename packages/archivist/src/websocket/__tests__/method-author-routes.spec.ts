import { ADMIN_REQUIRED_MESSAGE } from "@relica/websocket-contracts";
import { MethodHandlers } from "../handlers/method.handlers";

/**
 * #1326: only an admin may define, update or remove a method. Archivist
 * checks the caller description Portal sends, before anything is written.
 */
describe("method author routes (#1326)", () => {
  const author = {
    defineMethod: jest.fn().mockResolvedValue({ methodEntityUid: 1 }),
    updateDefinition: jest.fn().mockResolvedValue({ methodEntityUid: 1 }),
    removeDefinition: jest.fn().mockResolvedValue({ removed: true }),
  };
  const handlers = new MethodHandlers({} as any, author as any, {} as any);
  const scope = (isAdmin: boolean) => ({
    visibleCollections: [500, 1049],
    writableCollections: [500],
    defaultCollectionId: 500,
    isAdmin,
  });
  const define = {
    name: "fx_noop",
    kindUid: 730044,
    params: [],
    dsl: "return $self",
  };
  const update = { methodEntityUid: 9, dsl: "return $self" };

  beforeEach(() => jest.clearAllMocks());

  describe("a non-admin", () => {
    it("can't define a method", async () => {
      await expect(
        handlers.handleMethodDefine(
          { ...define, callerScope: scope(false) },
          {} as any,
        ),
      ).rejects.toThrow(ADMIN_REQUIRED_MESSAGE);
      expect(author.defineMethod).not.toHaveBeenCalled();
    });

    it("can't update one", async () => {
      await expect(
        handlers.handleMethodUpdateDefinition(
          { ...update, callerScope: scope(false) },
          {} as any,
        ),
      ).rejects.toThrow(ADMIN_REQUIRED_MESSAGE);
      expect(author.updateDefinition).not.toHaveBeenCalled();
    });

    it("can't remove one", async () => {
      await expect(
        handlers.handleMethodRemoveDefinition(
          { methodEntityUid: 9, deleteScope: scope(false) },
          {} as any,
        ),
      ).rejects.toThrow(ADMIN_REQUIRED_MESSAGE);
      expect(author.removeDefinition).not.toHaveBeenCalled();
    });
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
          { methodEntityUid: 9 },
          {} as any,
        ),
    ],
  ])("refuses %s without a caller description", async (_, call) => {
    await expect(call()).rejects.toThrow(/is required/);
    expect(author.defineMethod).not.toHaveBeenCalled();
    expect(author.updateDefinition).not.toHaveBeenCalled();
    expect(author.removeDefinition).not.toHaveBeenCalled();
  });

  describe("an admin", () => {
    it("defines a method", async () => {
      await handlers.handleMethodDefine(
        { ...define, callerScope: scope(true) },
        {} as any,
      );
      expect(author.defineMethod).toHaveBeenCalledWith(
        "fx_noop",
        730044,
        [],
        "return $self",
        undefined,
        undefined,
        undefined,
      );
    });

    it("updates one", async () => {
      await handlers.handleMethodUpdateDefinition(
        { ...update, callerScope: scope(true) },
        {} as any,
      );
      expect(author.updateDefinition).toHaveBeenCalledWith(9, {
        dsl: "return $self",
        params: undefined,
        returns: undefined,
        description: undefined,
      });
    });

    it("removes one, under the delete scope's own rules", async () => {
      await handlers.handleMethodRemoveDefinition(
        { methodEntityUid: 9, deleteScope: scope(true) },
        {} as any,
      );
      expect(author.removeDefinition).toHaveBeenCalledWith(9, scope(true));
    });
  });
});
