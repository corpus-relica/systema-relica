import { ClaritySocketClient, SUBMIT_TIMEOUT_MS } from "../ClaritySocketClient";
import {
  ClarityActions,
  SUBMIT_UNCERTAIN_MESSAGE,
} from "@relica/websocket-contracts";

// #1103: preview carries the caller's collections, which Clarity2's writers
// use to look up entity names.
describe("Clarity preview client", () => {
  const client = Object.create(
    ClaritySocketClient.prototype,
  ) as ClaritySocketClient;
  const send = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (client as any).sendRequestMessage = send;
  });

  it("sends the model with the caller's visible collections", async () => {
    const model = { type: "physical-object", name: "sports car" };
    await client.previewModel(model, ["500", "1049"]);

    expect(send.mock.calls).toEqual([
      [
        ClarityActions.PREVIEW_MODEL,
        { model, visibleCollections: ["500", "1049"] },
      ],
    ]);
  });
});

// #1261: a submit writes, so it is never queued and a timeout is uncertain.
describe("Clarity submit client", () => {
  const payload = {
    model: { modelType: "name" },
    visibleCollections: ["500"],
    callerScope: {
      visibleCollections: ["500"],
      writableCollections: ["500"],
      isAdmin: false,
    },
    author: "benson",
  };
  const clientWith = (connected: boolean, send: jest.Mock) => {
    const client = Object.create(
      ClaritySocketClient.prototype,
    ) as ClaritySocketClient;
    (client as any).sendRequestMessage = send;
    (client as any).isConnected = () => connected;
    return client;
  };

  it("sends the payload and waits longer than Clarity2's own calls", async () => {
    const send = jest.fn().mockResolvedValue({ outcome: "written" });
    await clientWith(true, send).submitModel(payload);
    expect(SUBMIT_TIMEOUT_MS).toBe(120_000);
    expect(send).toHaveBeenCalledWith(
      ClarityActions.SUBMIT_MODEL,
      payload,
      SUBMIT_TIMEOUT_MS,
    );
  });

  it("answers uncertain when Clarity2 doesn't answer in time", async () => {
    const send = jest
      .fn()
      .mockRejectedValue(new Error("Request timeout for clarity service"));
    await expect(clientWith(true, send).submitModel(payload)).resolves.toEqual({
      success: false,
      outcome: "uncertain",
      message: SUBMIT_UNCERTAIN_MESSAGE,
    });
  });

  it("passes any other error on", async () => {
    const send = jest.fn().mockRejectedValue(new Error("Delete denied"));
    await expect(clientWith(true, send).submitModel(payload)).rejects.toThrow(
      "Delete denied",
    );
  });

  it("refuses at once when Clarity2 isn't connected, never queueing", async () => {
    const send = jest.fn();
    await expect(clientWith(false, send).submitModel(payload)).rejects.toThrow(
      "nothing was written",
    );
    expect(send).not.toHaveBeenCalled();
  });
});
