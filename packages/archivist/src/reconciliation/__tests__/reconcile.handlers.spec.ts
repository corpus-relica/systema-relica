import { ReconcileHandlers } from "../../websocket/handlers/reconcile.handlers";

const callerScope = {
  visibleCollections: ["1000000000"],
  writableCollections: ["1000000000"],
  isAdmin: false,
};

describe("cut-off things handlers (#1397)", () => {
  const cutOff = { list: jest.fn().mockResolvedValue({ breaks: [] }) };
  const attachService = {
    preview: jest.fn().mockResolvedValue({ reasons: [] }),
    attach: jest.fn().mockResolvedValue({ outcome: "attached" }),
  };
  const handlers = new ReconcileHandlers(cutOff as any, attachService as any);
  const request = { breakUid: "9001", targetUid: "730044", author: "benson" };

  beforeEach(() => jest.clearAllMocks());

  it("lists with the caller description and the limit", async () => {
    await handlers.handleList({ limit: 5, callerScope });
    expect(cutOff.list).toHaveBeenCalledWith(callerScope, 5);
  });

  it("previews and attaches with the request apart from the caller", async () => {
    await handlers.handlePreview({ ...request, callerScope });
    await handlers.handleAttach({ ...request, callerScope });
    expect(attachService.preview).toHaveBeenCalledWith(request, callerScope);
    expect(attachService.attach).toHaveBeenCalledWith(request, callerScope);
  });

  it("refuses a payload without a caller description or an author", async () => {
    await expect(handlers.handleList({})).rejects.toThrow("callerScope");
    await expect(handlers.handleAttach(request)).rejects.toThrow("callerScope");
    await expect(
      handlers.handleAttach({
        breakUid: "9001",
        targetUid: "730044",
        callerScope,
      }),
    ).rejects.toThrow("author");
    expect(attachService.attach).not.toHaveBeenCalled();
  });
});
