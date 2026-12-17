import { MESSAGE_METADATA } from "@nestjs/websockets/constants";
import { SearchActions } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { SearchHandlers } from "../handlers/search.handlers";

/**
 * #1427: search:suggest-supertype is a real route on the gateway (handler-class
 * decorators are inert, #835), and the handler hands the input and the
 * caller's collections to PlacementService apart.
 */
describe("search:suggest-supertype route", () => {
  it("is subscribed on ArchivistGateway", () => {
    const proto = ArchivistGateway.prototype;
    const routes = Object.getOwnPropertyNames(proto)
      .map((name) => Object.getOwnPropertyDescriptor(proto, name)?.value)
      .filter((member) => typeof member === "function")
      .map((method) => Reflect.getMetadata(MESSAGE_METADATA, method))
      .filter(Boolean);
    expect(routes).toContain(SearchActions.SUGGEST_SUPERTYPE);
  });

  const placementService = {
    suggest: jest.fn().mockResolvedValue({ answers: [] }),
  };
  const handlers = new SearchHandlers(
    {} as any,
    {} as any,
    placementService as any,
  );
  beforeEach(() => placementService.suggest.mockClear());

  const concept = { term: "hovercraft", definition: "a vehicle on air" };

  it("passes the input and the collections apart", async () => {
    await handlers.handleSuggestSupertype(
      { concepts: [concept], visibleCollections: ["1049"] },
      {} as any,
    );
    expect(placementService.suggest).toHaveBeenCalledWith(
      { concepts: [concept] },
      ["1049"],
    );
  });

  it.each([
    ["no collections", { concepts: [concept] }, "visibleCollections"],
    ["no concepts", { concepts: [], visibleCollections: ["1"] }, "concepts"],
    [
      "a concept with no definition",
      { concepts: [{ term: "x" }], visibleCollections: ["1"] },
      "definition",
    ],
  ])("refuses %s", async (_what, payload, field) => {
    await expect(
      handlers.handleSuggestSupertype(payload, {} as any),
    ).rejects.toThrow(
      new RegExp(`Invalid search:suggest-supertype payload: .*${field}`),
    );
    expect(placementService.suggest).not.toHaveBeenCalled();
  });
});
