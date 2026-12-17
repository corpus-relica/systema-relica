import { ReconcileActions } from "@relica/websocket-contracts";
import { ArchivistSocketClient } from "../ArchivistSocketClient";

const callerScope = {
  visibleCollections: ["1000000000"],
  writableCollections: ["1000000000"],
  isAdmin: false,
};

const attach = {
  breakUid: "1900000001",
  targetUid: "730044",
  author: "benson",
  callerScope,
};

// #1397: an attach queued for a reconnect would write after its caller gave
// up, so all three refuse at once while Archivist is away.
describe("cut-off things requests (#1397)", () => {
  let client: ArchivistSocketClient;
  let send: jest.Mock;
  let connected: boolean;

  beforeEach(() => {
    client = Object.create(
      ArchivistSocketClient.prototype,
    ) as ArchivistSocketClient;
    send = jest.fn().mockResolvedValue({ answer: true });
    connected = true;
    (client as any).sendRequestMessage = send;
    (client as any).isConnected = () => connected;
  });

  it("sends the list, preview and attach with their payloads", async () => {
    await client.listCutOff({ limit: 10, callerScope });
    await client.previewAttach(attach);
    await client.attachCutOff(attach);
    expect(send.mock.calls).toEqual([
      [ReconcileActions.LIST_CUT_OFF, { limit: 10, callerScope }],
      [ReconcileActions.PREVIEW_ATTACH, attach],
      [ReconcileActions.ATTACH, attach],
    ]);
  });

  it("refuses at once when Archivist isn't connected, never queueing", async () => {
    connected = false;
    await expect(client.listCutOff({ callerScope })).rejects.toThrow(
      "Archivist isn't connected.",
    );
    await expect(client.previewAttach(attach)).rejects.toThrow(
      "Archivist isn't connected.",
    );
    await expect(client.attachCutOff(attach)).rejects.toThrow(
      "Archivist isn't connected.",
    );
    expect(send).not.toHaveBeenCalled();
  });
});
