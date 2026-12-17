import { StatsActions } from "@relica/websocket-contracts";
import { ArchivistSocketClient } from "../ArchivistSocketClient";

const callerScope = {
  visibleCollections: ["1000000000"],
  writableCollections: ["1000000000"],
  isAdmin: false,
};

// #1043: a dashboard request queued for a reconnect would answer a page
// that has long moved on, so both refuse at once.
describe("dashboard stats requests (#1043)", () => {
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

  it("sends stats:get and stats:run-sweep with their payloads", async () => {
    const get = {
      checks: [{ name: "row-counts" as const, maxAge: 60 }],
      callerScope,
    };
    await client.getStats(get);
    await client.runStatsSweep({ name: "name-drift", callerScope });
    expect(send).toHaveBeenNthCalledWith(1, StatsActions.GET, get);
    expect(send).toHaveBeenNthCalledWith(2, StatsActions.RUN_SWEEP, {
      name: "name-drift",
      callerScope,
    });
  });

  it("refuses at once when Archivist isn't connected, never queueing", async () => {
    connected = false;
    await expect(client.getStats({ checks: [], callerScope })).rejects.toThrow(
      "Archivist isn't connected.",
    );
    await expect(
      client.runStatsSweep({ name: "name-drift", callerScope }),
    ).rejects.toThrow("Archivist isn't connected.");
    expect(send).not.toHaveBeenCalled();
  });
});
