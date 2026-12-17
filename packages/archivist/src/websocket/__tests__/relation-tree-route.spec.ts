import { MESSAGE_METADATA } from "@nestjs/websockets/constants";
import { FactActions } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { FactHandlers } from "../handlers/fact.handlers";

/**
 * #1358: fact:getRelationTree is a real route on the gateway (handler
 * decorators are inert, #835) and always reads with the caller's scope.
 */
describe("fact:getRelationTree route", () => {
  it("is subscribed on ArchivistGateway", () => {
    const proto = ArchivistGateway.prototype;
    const routes = Object.getOwnPropertyNames(proto)
      .map((name) => Object.getOwnPropertyDescriptor(proto, name)?.value)
      .filter((member) => typeof member === "function")
      .map((method) => Reflect.getMetadata(MESSAGE_METADATA, method))
      .filter(Boolean);
    expect(routes).toContain(FactActions.GET_RELATION_TREE);
  });

  describe("FactHandlers.handleGetRelationTree", () => {
    const tree = { members: ["11"], links: [], ends: ["11"], truncated: false };
    const factService = { relationTree: jest.fn().mockResolvedValue(tree) };
    const handlers = new FactHandlers(factService as any, {} as any);

    beforeEach(() => jest.clearAllMocks());

    it("reads the relation with the caller's collections", async () => {
      expect(
        await handlers.handleGetRelationTree(
          { uid: "11", relationUid: "1393", visibleCollections: ["1045"] },
          {} as any,
        ),
      ).toEqual(tree);
      expect(factService.relationTree).toHaveBeenCalledWith("11", "1393", [
        "1045",
      ]);
    });

    it("refuses a payload with no collections or no relation", async () => {
      await expect(
        handlers.handleGetRelationTree(
          { uid: "11", relationUid: "1393" },
          {} as any,
        ),
      ).rejects.toThrow("visibleCollections");
      await expect(
        handlers.handleGetRelationTree(
          { uid: "11", visibleCollections: ["1045"] },
          {} as any,
        ),
      ).rejects.toThrow("relationUid");
      expect(factService.relationTree).not.toHaveBeenCalled();
    });
  });
});
