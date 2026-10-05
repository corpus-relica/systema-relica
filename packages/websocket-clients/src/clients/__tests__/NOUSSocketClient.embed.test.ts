import { NOUSActions } from "@relica/websocket-contracts";
import { NOUSSocketClient, NOUSUnavailableError } from "../NOUSSocketClient";

/**
 * Embedding is called by Archivist, which must fall back to trigram search
 * when NOUS is away (#962). The base client QUEUES requests made while
 * disconnected, with no timeout, and flushes them all on reconnect: a search
 * would hang for as long as NOUS is down and then add to a burst. `embed`
 * therefore refuses at once instead.
 */
describe("NOUSSocketClient.embed", () => {
  const makeClient = () =>
    new NOUSSocketClient({ get: () => undefined } as any);

  it("throws NOUSUnavailableError without queueing when disconnected", async () => {
    const client = makeClient();
    const emit = jest.fn();
    (client as any).socket = { connected: false, active: true, emit };

    await expect(client.embed({ texts: ["car"] })).rejects.toBeInstanceOf(
      NOUSUnavailableError,
    );
    expect(emit).not.toHaveBeenCalled();
    expect((client as any).messageQueue).toHaveLength(0);
  });

  it("starts connecting, without waiting, when no socket exists yet", async () => {
    const client = makeClient();
    const connect = jest
      .spyOn(client, "connect")
      .mockRejectedValue(new Error("refused"));

    await expect(client.embed({ texts: ["car"] })).rejects.toBeInstanceOf(
      NOUSUnavailableError,
    );
    expect(connect).toHaveBeenCalledTimes(1);
  });

  it("sends the request on the embed action and resolves a failure as data", async () => {
    const client = makeClient();
    const failure = {
      ok: false,
      code: "not_configured",
      message: "OPENAI_API_KEY is not set",
    };
    const emit = jest.fn((_action, _message, ack) => ack(failure));
    (client as any).socket = { connected: true, emit };

    await expect(
      client.embed({ texts: ["car"], inputType: "query" }),
    ).resolves.toEqual(failure);
    expect(emit.mock.calls[0][0]).toBe(NOUSActions.EMBED);
    expect(emit.mock.calls[0][1].payload).toEqual({
      texts: ["car"],
      inputType: "query",
    });
  });
});
