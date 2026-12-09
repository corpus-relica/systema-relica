import {
  NOUSSocketClient,
  NOUSUnavailableError,
} from "@relica/websocket-clients";
import { JUDGE_COOLDOWN_MS, JudgeClient } from "../judge-client.service";

// #1309: the judge client never throws and never queues (like EmbeddingClient).
describe("JudgeClient", () => {
  const item = {
    mention: { mention: "Trinity", want: "individual" as const },
    candidates: [],
    retrieval: { vectors: "used" as const },
  };
  const ok = {
    ok: true,
    judgements: [
      { verdict: "matched", uid: "1", probability: 0.9, probabilities: [] },
    ],
    model: "jev-1.13.0",
    cutoff: 0.75,
    calibrated: false,
  };
  const make = (judge: jest.Mock) => {
    const client = new JudgeClient({ judge } as unknown as NOUSSocketClient);
    let t = 1_000_000;
    client.now = () => t;
    return { client, advance: (ms: number) => (t += ms) };
  };

  it("passes NOUS's judgements through", async () => {
    const { client } = make(jest.fn().mockResolvedValue(ok));
    await expect(client.judge([item])).resolves.toEqual(ok);
  });

  it("answers unavailable when NOUS isn't connected, then pauses", async () => {
    const judge = jest.fn().mockRejectedValue(new NOUSUnavailableError());
    const { client, advance } = make(judge);
    await expect(client.judge([item])).resolves.toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    await expect(client.judge([item])).resolves.toMatchObject({
      ok: false,
      reason: "unavailable",
    });
    expect(judge).toHaveBeenCalledTimes(1);
    advance(JUDGE_COOLDOWN_MS + 1);
    judge.mockResolvedValue(ok);
    await expect(client.judge([item])).resolves.toEqual(ok);
  });

  it("reports NOUS's own failure as data, and a wrong count as a provider error", async () => {
    const { client } = make(
      jest.fn().mockResolvedValue({
        ok: false,
        code: "not_configured",
        message: "no key",
      }),
    );
    await expect(client.judge([item])).resolves.toEqual({
      ok: false,
      reason: "not_configured",
      message: "no key",
    });
    const { client: c2 } = make(
      jest.fn().mockResolvedValue({ ...ok, judgements: [] }),
    );
    await expect(c2.judge([item])).resolves.toMatchObject({
      ok: false,
      reason: "provider_error",
    });
  });

  it("doesn't pause after an invalid request, and refuses an empty one", async () => {
    const judge = jest
      .fn()
      .mockResolvedValue({ ok: false, code: "invalid", message: "bad" });
    const { client } = make(judge);
    await client.judge([item]);
    await client.judge([item]);
    expect(judge).toHaveBeenCalledTimes(2);
    await expect(client.judge([])).resolves.toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });
});
