import { MESSAGE_METADATA } from "@nestjs/websockets/constants";
import { SearchActions } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { SearchHandlers } from "../handlers/search.handlers";

/**
 * #1309: search:resolve is a real route on the gateway (handler-class
 * decorators are inert, #835), and the handler hands the input and the
 * caller's collections to ResolveService apart.
 */
describe("search:resolve route", () => {
  it("is subscribed on ArchivistGateway", () => {
    const proto = ArchivistGateway.prototype;
    const routes = Object.getOwnPropertyNames(proto)
      .map((name) => Object.getOwnPropertyDescriptor(proto, name)?.value)
      .filter((member) => typeof member === "function")
      .map((method) => Reflect.getMetadata(MESSAGE_METADATA, method))
      .filter(Boolean);
    expect(routes).toContain(SearchActions.RESOLVE);
  });

  const resolveService = {
    resolve: jest.fn().mockResolvedValue({ answers: [] }),
  };
  const handlers = new SearchHandlers(
    {} as any,
    resolveService as any,
    {} as any,
  );
  beforeEach(() => resolveService.resolve.mockClear());

  it("passes the input and the collections apart", async () => {
    await handlers.handleResolve(
      {
        mentions: [{ mention: "Trinity", want: "individual" }],
        visibleCollections: ["1049"],
      },
      {} as any,
    );
    expect(resolveService.resolve).toHaveBeenCalledWith(
      { mentions: [{ mention: "Trinity", want: "individual" }] },
      ["1049"],
    );
  });

  it.each([
    [
      "no collections",
      { mentions: [{ mention: "x", want: "any" }] },
      "visibleCollections",
    ],
    ["no mentions", { mentions: [], visibleCollections: ["1"] }, "mentions"],
    [
      "a value with no kind",
      {
        mentions: [{ mention: "grey", want: "value" }],
        visibleCollections: ["1"],
      },
      "under",
    ],
  ])("refuses %s", async (_what, payload, field) => {
    await expect(handlers.handleResolve(payload, {} as any)).rejects.toThrow(
      new RegExp(`Invalid search:resolve payload: .*${field}`),
    );
    expect(resolveService.resolve).not.toHaveBeenCalled();
  });
});
