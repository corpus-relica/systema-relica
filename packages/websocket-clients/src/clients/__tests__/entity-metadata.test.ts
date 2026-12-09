import { ArchivistSocketClient } from "../ArchivistSocketClient";
import { EntityActions } from "@relica/websocket-contracts";

describe("Archivist metadata client", () => {
  const client = Object.create(
    ArchivistSocketClient.prototype,
  ) as ArchivistSocketClient;
  const send = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });
  it.each([1, 500])(
    "sends one request for %s UIDs and validates the result",
    async (count) => {
      send.mockResolvedValue({
        entities: [{ uid: "1", nature: "kind", category: "anything" }],
      });
      const uids = Array.from({ length: count }, (_, i) => String(i + 1));
      expect(
        (await client.getEntitiesMetadata(uids, ["10"])).entities,
      ).toHaveLength(1);
      expect(send).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(EntityActions.METADATA_GET, {
        uids,
        visibleCollections: ["10"],
      });
    },
  );
  it("asks for depth when told to and keeps it in the result (#1401)", async () => {
    send.mockResolvedValue({
      entities: [{ uid: "1", nature: "kind", category: "role", depth: 2 }],
    });
    expect(
      (await client.getEntitiesMetadata(["1"], ["10"], { depth: true }))
        .entities,
    ).toEqual([{ uid: "1", nature: "kind", category: "role", depth: 2 }]);
    expect(send).toHaveBeenCalledWith(EntityActions.METADATA_GET, {
      uids: ["1"],
      visibleCollections: ["10"],
      withDepth: true,
    });
  });
  it("rejects malformed input before sending, malformed responses and upstream errors", async () => {
    await expect(client.getEntitiesMetadata(["0"], ["10"])).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValue({ success: false });
    await expect(client.getEntitiesMetadata(["1"], ["10"])).rejects.toThrow();
    send.mockRejectedValue(new Error("offline"));
    await expect(client.getEntitiesMetadata(["1"], ["10"])).rejects.toThrow(
      "offline",
    );
  });
});
