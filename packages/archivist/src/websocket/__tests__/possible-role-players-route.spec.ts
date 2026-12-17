import { MESSAGE_METADATA } from "@nestjs/websockets/constants";
import { FactActions } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { FactHandlers } from "../handlers/fact.handlers";

/**
 * #1246: fact:getPossibleRolePlayers is a real route on the gateway (handler
 * decorators are inert, #835) and always reads with the caller's scope.
 */
describe("fact:getPossibleRolePlayers route", () => {
  it("is subscribed on ArchivistGateway", () => {
    const proto = ArchivistGateway.prototype;
    const routes = Object.getOwnPropertyNames(proto)
      .map((name) => Object.getOwnPropertyDescriptor(proto, name)?.value)
      .filter((member) => typeof member === "function")
      .map((method) => Reflect.getMetadata(MESSAGE_METADATA, method))
      .filter(Boolean);
    expect(routes).toContain(FactActions.GET_POSSIBLE_ROLE_PLAYERS);
  });

  describe("FactHandlers.handleGetPossibleRolePlayers", () => {
    const gellishBaseService = {
      getPossibleRolePlayers: jest.fn().mockResolvedValue([]),
      _getPossibleRolePlayersInternal: jest.fn(),
    };
    const handlers = new FactHandlers({} as any, gellishBaseService as any);

    beforeEach(() => jest.clearAllMocks());

    it("reads with the caller's collections", async () => {
      await handlers.handleGetPossibleRolePlayers(
        { uid: "640118", visibleCollections: ["1045"] },
        {} as any,
      );
      expect(gellishBaseService.getPossibleRolePlayers).toHaveBeenCalledWith(
        "640118",
        ["1045"],
      );
      expect(
        gellishBaseService._getPossibleRolePlayersInternal,
      ).not.toHaveBeenCalled();
    });

    it("refuses a payload with no collections", async () => {
      await expect(
        handlers.handleGetPossibleRolePlayers({ uid: "640118" }, {} as any),
      ).rejects.toThrow("visibleCollections");
      expect(gellishBaseService.getPossibleRolePlayers).not.toHaveBeenCalled();
    });
  });
});
