import { ConfigService } from "@nestjs/config";
import {
  MethodActions,
  SCRIPT_COMMIT_UNCERTAIN_MESSAGE,
} from "@relica/websocket-contracts";
import {
  ArchivistSocketClient,
  DRY_RUN_TIMEOUT_MS,
} from "../ArchivistSocketClient";
import {
  BaseWebSocketClient,
  REQUEST_TIMEOUT_MS,
} from "../BaseWebSocketClient";

// #1265: the method dry runs check every fact they would write, so they
// wait 120 s for Archivist; every other request keeps 30 s.
describe("method dry-run request timeout (#1265)", () => {
  it("gives both dry runs 120 s", async () => {
    const client = Object.create(
      ArchivistSocketClient.prototype,
    ) as ArchivistSocketClient;
    const send = jest.fn().mockResolvedValue({});
    (client as any).sendRequestMessage = send;

    await client.dryRunInvokeMethod("5", "m", {}, ["500"]);
    await client.dryRunMethodScript({
      steps: [{ target: "5", method: "m" }],
      visibleCollections: ["500"],
    });

    expect(DRY_RUN_TIMEOUT_MS).toBe(120_000);
    expect(send.mock.calls.map(([action, , ms]) => [action, ms])).toEqual([
      [MethodActions.DRY_RUN, DRY_RUN_TIMEOUT_MS],
      [MethodActions.DRY_RUN_SCRIPT, DRY_RUN_TIMEOUT_MS],
    ]);
  });

  describe("commitMethodScript (#1276)", () => {
    const payload = {
      steps: [{ target: "5", method: "m" }],
      key: "k",
      visibleCollections: ["500"],
    };
    const clientWith = (connected: boolean, send: jest.Mock) => {
      const client = Object.create(
        ArchivistSocketClient.prototype,
      ) as ArchivistSocketClient;
      (client as any).sendRequestMessage = send;
      (client as any).isConnected = () => connected;
      return client;
    };

    it("waits as long as the dry runs", async () => {
      const send = jest.fn().mockResolvedValue({ outcome: "committed" });
      await clientWith(true, send).commitMethodScript(payload);
      expect(send).toHaveBeenCalledWith(
        MethodActions.COMMIT_SCRIPT,
        payload,
        DRY_RUN_TIMEOUT_MS,
      );
    });

    it("answers uncertain when Archivist doesn't answer in time", async () => {
      const send = jest
        .fn()
        .mockRejectedValue(new Error("Request timeout for archivist service"));
      await expect(
        clientWith(true, send).commitMethodScript(payload),
      ).resolves.toEqual({
        outcome: "uncertain",
        message: SCRIPT_COMMIT_UNCERTAIN_MESSAGE,
      });
    });

    it("refuses at once when Archivist isn't connected, never queueing", async () => {
      const send = jest.fn();
      await expect(
        clientWith(false, send).commitMethodScript(payload),
      ).rejects.toThrow("nothing was committed");
      expect(send).not.toHaveBeenCalled();
    });

    it("passes other failures on", async () => {
      const send = jest.fn().mockRejectedValue(new Error("Delete denied"));
      await expect(
        clientWith(true, send).commitMethodScript(payload),
      ).rejects.toThrow("Delete denied");
    });
  });

  describe("sendRequestMessage", () => {
    class TestClient extends BaseWebSocketClient {
      constructor() {
        super({ get: jest.fn() } as unknown as ConfigService, "test", 3000);
      }
      send(action: string, timeoutMs?: number) {
        return this.sendRequestMessage(action, {}, timeoutMs);
      }
    }

    let client: TestClient;

    beforeEach(() => {
      jest.useFakeTimers();
      client = new TestClient();
      // Connected, but Archivist never answers.
      (client as any).socket = { connected: true, emit: jest.fn() };
    });

    afterEach(() => jest.useRealTimers());

    it("rejects after 30 s by default", async () => {
      const answer = client.send("slow");
      const settled = jest.fn();
      answer.catch(settled);

      jest.advanceTimersByTime(REQUEST_TIMEOUT_MS - 1);
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();

      jest.advanceTimersByTime(1);
      await expect(answer).rejects.toThrow("Request timeout for test service");
    });

    it("waits as long as the call asks", async () => {
      const answer = client.send("slow", 120_000);
      const settled = jest.fn();
      answer.catch(settled);

      jest.advanceTimersByTime(REQUEST_TIMEOUT_MS);
      await Promise.resolve();
      expect(settled).not.toHaveBeenCalled();

      jest.advanceTimersByTime(120_000 - REQUEST_TIMEOUT_MS);
      await expect(answer).rejects.toThrow("Request timeout for test service");
    });
  });
});
