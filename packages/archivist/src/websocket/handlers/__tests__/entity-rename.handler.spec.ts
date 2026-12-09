import { DeleteScope } from "@relica/websocket-contracts";
import { EntityHandlers } from "../entity.handlers";

const callerScope: DeleteScope = {
  visibleCollections: ["500"],
  writableCollections: ["500"],
  isAdmin: false,
};

/**
 * Unit tests for EntityHandlers.handleEntityRename (#833).
 * The handler is a thin validate-and-delegate over EntityRetrievalService.
 */
describe("EntityHandlers.handleEntityRename (#833)", () => {
  let renameEntity: jest.Mock;
  let handlers: EntityHandlers;
  const client: any = {};

  beforeEach(() => {
    renameEntity = jest.fn();
    const entityRetrievalService: any = { renameEntity };
    handlers = new EntityHandlers(
      {} as any, // gellishBaseService
      entityRetrievalService,
      {} as any, // submissionService
      {} as any, // entityService
    );
  });

  it("delegates to renameEntity with a trimmed name and returns the result", async () => {
    renameEntity.mockResolvedValue({
      success: true,
      entity_uid: "42",
      new_name: "Widget",
      updatedRowCount: 7,
    });

    const res = await handlers.handleEntityRename(
      { entity_uid: "42", new_name: "  Widget  ", callerScope },
      client,
    );

    expect(renameEntity).toHaveBeenCalledWith("42", "Widget", callerScope);
    expect(res).toEqual({
      success: true,
      entity_uid: "42",
      new_name: "Widget",
      updatedRowCount: 7,
    });
  });

  it.each([
    ["zero", 0],
    ["negative", -5],
    ["non-integer", 1.5],
    ["number (a UID is text)", 42],
    ["text zero", "0"],
    ["leading-zero", "042"],
    ["non-UID text", "x" as any],
    ["missing", undefined as any],
  ])("rejects a %s entity_uid", async (_label, entity_uid) => {
    await expect(
      handlers.handleEntityRename(
        { entity_uid, new_name: "X", callerScope } as any,
        client,
      ),
    ).rejects.toThrow(/entity_uid/);
    expect(renameEntity).not.toHaveBeenCalled();
  });

  it.each([
    ["empty", ""],
    ["whitespace", "   "],
    ["missing", undefined as any],
  ])("rejects a %s new_name", async (_label, new_name) => {
    await expect(
      handlers.handleEntityRename(
        { entity_uid: "42", new_name, callerScope } as any,
        client,
      ),
    ).rejects.toThrow(/new_name/);
    expect(renameEntity).not.toHaveBeenCalled();
  });

  it("propagates a service failure as a thrown error", async () => {
    renameEntity.mockResolvedValue({ success: false, error: "db down" });

    await expect(
      handlers.handleEntityRename(
        { entity_uid: "42", new_name: "X", callerScope },
        client,
      ),
    ).rejects.toThrow("db down");
  });

  it("rejects a payload without callerScope before touching the service (#1074)", async () => {
    await expect(
      handlers.handleEntityRename(
        { entity_uid: "42", new_name: "X" } as any,
        client,
      ),
    ).rejects.toThrow("callerScope is required");
    expect(renameEntity).not.toHaveBeenCalled();
  });
});
