import { NOUSActions } from "@relica/websocket-contracts";
import { NOUSSocketClient, NOUSUnavailableError } from "../NOUSSocketClient";

/**
 * The placer (#1427) is called by Archivist, which answers `review`
 * when NOUS is away: like `judge`, `place` refuses at once instead of queueing.
 */
describe("NOUSSocketClient.place", () => {
  const makeClient = () =>
    new NOUSSocketClient({ get: () => undefined } as any);
  const request = {
    concepts: [
      {
        term: "flashlight",
        definition: "a small portable electric lamp",
        found: ["730110"],
        retrieval: { vectors: "used" as const },
      },
    ],
    spine: [["730110", "lamp", "730050", "device", "that emits light"]] as [
      string,
      string,
      string,
      string,
      string,
    ][],
    excluded: ["192806"],
  };

  it("throws NOUSUnavailableError without queueing when disconnected", async () => {
    const client = makeClient();
    const emit = jest.fn();
    (client as any).socket = { connected: false, active: true, emit };
    await expect(client.place(request)).rejects.toBeInstanceOf(
      NOUSUnavailableError,
    );
    expect(emit).not.toHaveBeenCalled();
    expect((client as any).messageQueue).toHaveLength(0);
  });

  it("sends the request on the place action and resolves a failure as data", async () => {
    const client = makeClient();
    const failure = {
      ok: false,
      code: "not_configured",
      message: "TYPESAFE_API_KEY is not set",
    };
    const emit = jest.fn((_action, _message, ack) => ack(failure));
    (client as any).socket = { connected: true, emit };
    await expect(client.place(request)).resolves.toEqual(failure);
    expect(emit.mock.calls[0][0]).toBe(NOUSActions.PLACE);
    expect(emit.mock.calls[0][1].payload).toEqual(request);
  });
});
