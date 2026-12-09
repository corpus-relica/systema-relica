import { MESSAGE_METADATA } from "@nestjs/websockets/constants";
import { EmbeddingActions } from "@relica/websocket-contracts";
import { ArchivistGateway } from "../archivist.gateway";
import { EmbeddingHandlers } from "../handlers/embedding.handlers";

/**
 * #963: the backfill actions are real routes on the gateway (handler
 * decorators are inert, #835; a missing route is a silent 30 s timeout).
 */
describe("embeddings backfill routes", () => {
  it("are subscribed on ArchivistGateway", () => {
    const proto = ArchivistGateway.prototype;
    const routes = Object.getOwnPropertyNames(proto)
      .map((name) => Object.getOwnPropertyDescriptor(proto, name)?.value)
      .filter((member) => typeof member === "function")
      .map((method) => Reflect.getMetadata(MESSAGE_METADATA, method))
      .filter(Boolean);
    expect(routes).toEqual(
      expect.arrayContaining([
        EmbeddingActions.BACKFILL_START,
        EmbeddingActions.BACKFILL_STATUS,
      ]),
    );
  });

  describe("EmbeddingHandlers", () => {
    const backfill = {
      start: jest.fn().mockReturnValue({ status: "running" }),
      status: jest.fn().mockReturnValue({ status: "idle" }),
    };
    const handlers = new EmbeddingHandlers(backfill as any);

    beforeEach(() => jest.clearAllMocks());

    it("starts with the parsed scope, dropping anything else", () => {
      handlers.handleBackfillStart({
        collectionUid: "1000000000",
        force: true,
        userId: 7,
      });
      expect(backfill.start).toHaveBeenCalledWith({
        uids: undefined,
        collectionUid: "1000000000",
        force: true,
      });
    });

    it("treats no payload as the whole corpus", () => {
      handlers.handleBackfillStart(undefined);
      expect(backfill.start).toHaveBeenCalledWith({
        uids: undefined,
        collectionUid: undefined,
        force: undefined,
      });
    });

    it("refuses both uids and a collection", () => {
      expect(() =>
        handlers.handleBackfillStart({ uids: ["1"], collectionUid: "2" }),
      ).toThrow("not both");
      expect(backfill.start).not.toHaveBeenCalled();
    });

    it("reports the status", () => {
      expect(handlers.handleBackfillStatus()).toEqual({ status: "idle" });
    });
  });
});
