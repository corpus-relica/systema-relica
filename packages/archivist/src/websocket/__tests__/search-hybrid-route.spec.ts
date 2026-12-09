import { MESSAGE_METADATA } from "@nestjs/websockets/constants";
import { SearchActions } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { SearchHandlers } from "../handlers/search.handlers";

/**
 * #959: search:hybrid is a real route on the gateway. Decorators on the
 * handler classes are inert (#835), so a route missing here would time out
 * with no error.
 */
describe("search:hybrid route", () => {
  it("is subscribed on ArchivistGateway", () => {
    const proto = ArchivistGateway.prototype;
    const routes = Object.getOwnPropertyNames(proto)
      .map((name) => Object.getOwnPropertyDescriptor(proto, name)?.value)
      .filter((member) => typeof member === "function")
      .map((method) => Reflect.getMetadata(MESSAGE_METADATA, method))
      .filter(Boolean);
    expect(routes).toContain(SearchActions.HYBRID);
  });

  describe("SearchHandlers.handleHybridSearch", () => {
    const searchService = {
      searchHybrid: jest.fn().mockResolvedValue({ hits: [] }),
    };
    const handlers = new SearchHandlers(
      searchService as any,
      {} as any,
      {} as any,
    );

    beforeEach(() => searchService.searchHybrid.mockClear());

    it("passes the input and the collections apart", async () => {
      await handlers.handleHybridSearch(
        {
          query: "car",
          filter: { type: "constraint", uid: "670122" },
          limit: 5,
          visibleCollections: ["1049"],
        },
        {} as any,
      );

      expect(searchService.searchHybrid).toHaveBeenCalledWith(
        {
          query: "car",
          filter: { type: "constraint", uid: "670122" },
          limit: 5,
        },
        [1049],
      );
    });

    it("passes collectionUID on with the input (#1217)", async () => {
      await handlers.handleHybridSearch(
        { query: "car", collectionUID: "1049", visibleCollections: ["1049"] },
        {} as any,
      );

      expect(searchService.searchHybrid).toHaveBeenCalledWith(
        { query: "car", collectionUID: "1049" },
        [1049],
      );
    });

    it.each([
      ["no collections", { query: "car" }, "visibleCollections"],
      ["no term", { visibleCollections: ["1049"] }, "query"],
      [
        "a limit above 100",
        { query: "car", limit: 500, visibleCollections: ["1049"] },
        "limit",
      ],
      [
        "a collectionUID that is not a positive integer",
        { query: "car", collectionUID: -3, visibleCollections: ["1049"] },
        "collectionUID",
      ],
    ])(
      "refuses a payload with %s, naming the field",
      async (_l, data, field) => {
        await expect(
          handlers.handleHybridSearch(data, {} as any),
        ).rejects.toThrow(field);
        expect(searchService.searchHybrid).not.toHaveBeenCalled();
      },
    );
  });
});
