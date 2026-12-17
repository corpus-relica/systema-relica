import { NOUSActions } from "@relica/websocket-contracts";
import { NOUSSocketClient, NOUSUnavailableError } from "../NOUSSocketClient";

/**
 * Resolve's judge (#1309) is called by Archivist, which answers `ambiguous`
 * when NOUS is away: like `embed`, `judge` refuses at once instead of queueing.
 */
describe("NOUSSocketClient.judge", () => {
  const makeClient = () =>
    new NOUSSocketClient({ get: () => undefined } as any);
  const request = {
    items: [
      {
        mention: { mention: "Trinity", want: "individual" as const },
        candidates: [],
        retrieval: { vectors: "used" as const },
      },
    ],
  };

  it("throws NOUSUnavailableError without queueing when disconnected", async () => {
    const client = makeClient();
    const emit = jest.fn();
    (client as any).socket = { connected: false, active: true, emit };
    await expect(client.judge(request)).rejects.toBeInstanceOf(
      NOUSUnavailableError,
    );
    expect(emit).not.toHaveBeenCalled();
    expect((client as any).messageQueue).toHaveLength(0);
  });

  it("sends the request on the judge action and resolves a failure as data", async () => {
    const client = makeClient();
    const failure = {
      ok: false,
      code: "not_configured",
      message: "TYPESAFE_API_KEY is not set",
    };
    const emit = jest.fn((_action, _message, ack) => ack(failure));
    (client as any).socket = { connected: true, emit };
    await expect(client.judge(request)).resolves.toEqual(failure);
    expect(emit.mock.calls[0][0]).toBe(NOUSActions.JUDGE);
    expect(emit.mock.calls[0][1].payload).toEqual(request);
  });
});
