import { MESSAGE_METADATA } from "@nestjs/websockets/constants";
import { MethodActions } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { MethodHandlers } from "../handlers/method.handlers";

/**
 * #1276: method:commit-script is a real route on the gateway (handler-class
 * decorators are inert, #835), and passes the key with the script.
 */
describe("method:commit-script route", () => {
  it("is subscribed on ArchivistGateway", () => {
    const proto = ArchivistGateway.prototype;
    const routes = Object.getOwnPropertyNames(proto)
      .map((name) => Object.getOwnPropertyDescriptor(proto, name)?.value)
      .filter((member) => typeof member === "function")
      .map((method) => Reflect.getMetadata(MESSAGE_METADATA, method))
      .filter(Boolean);
    expect(routes).toContain(MethodActions.COMMIT_SCRIPT);
  });

  describe("MethodHandlers.handleMethodCommitScript", () => {
    const runtime = {
      commitScript: jest.fn().mockResolvedValue({ outcome: "committed" }),
    };
    const handlers = new MethodHandlers(runtime as any, {} as any, {} as any);
    const steps = [{ let: "a", target: "730044", method: "create" }];

    beforeEach(() => runtime.commitScript.mockClear());

    it("passes the script, its key and the caller description", async () => {
      await handlers.handleMethodCommitScript(
        {
          steps,
          key: "k1",
          visibleCollections: ["500"],
          defaultCollectionId: "500",
          collectionUid: "77",
          ownedCollections: ["77"],
          isAdmin: true,
          author: "hugo",
          authorUid: "1000000081",
        },
        {} as any,
      );

      expect(runtime.commitScript).toHaveBeenCalledWith(
        steps,
        "k1",
        ["500"],
        "500",
        "77",
        true,
        ["77"],
        { author: { username: "hugo", personUid: "1000000081" } },
      );
    });

    it("refuses a payload without the dry run's key", async () => {
      await expect(
        handlers.handleMethodCommitScript(
          { steps, visibleCollections: ["500"] },
          {} as any,
        ),
      ).rejects.toThrow("key");
      expect(runtime.commitScript).not.toHaveBeenCalled();
    });
  });
});
