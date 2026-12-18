import { NOUSUnavailableError } from "@relica/websocket-clients";
import { EMBED_MAX_TEXTS_PER_REQUEST } from "@relica/websocket-contracts";
import {
  EMBED_COOLDOWN_MS,
  EmbeddingClient,
} from "../embedding-client.service";

const success = (texts: string[]) => ({
  ok: true as const,
  vectors: texts.map(() => [0.6, 0.8]),
  model: "openai/text-embedding-3-large@2",
  dimensions: 2,
  truncated: [] as number[],
});

function setup(embed: jest.Mock) {
  const client = new EmbeddingClient({ embed } as any);
  let clock = 1_000_000;
  client.now = () => clock;
  return {
    client,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

describe("EmbeddingClient", () => {
  it("returns NOUS's vectors with the model id", async () => {
    const embed = jest.fn(async ({ texts }) => success(texts));
    const { client } = setup(embed);

    const result = await client.embed(["car", "automobile"], "query");

    expect(result).toEqual(success(["car", "automobile"]));
    expect(embed).toHaveBeenCalledWith({
      texts: ["car", "automobile"],
      inputType: "query",
    });
  });

  it("answers unavailable at once when NOUS isn't connected, without throwing", async () => {
    const embed = jest.fn(async () => {
      throw new NOUSUnavailableError();
    });
    const { client } = setup(embed);

    await expect(client.embed(["car"])).resolves.toMatchObject({
      ok: false,
      reason: "unavailable",
    });
  });

  it("stops asking NOUS during the cooldown, then sends one probe", async () => {
    const embed = jest.fn(async (_request: any): Promise<any> => {
      throw new NOUSUnavailableError();
    });
    const { client, advance } = setup(embed);

    await client.embed(["car"]);
    advance(EMBED_COOLDOWN_MS - 1);
    await expect(client.embed(["car"])).resolves.toMatchObject({
      reason: "unavailable",
    });
    expect(embed).toHaveBeenCalledTimes(1);

    advance(1);
    embed.mockImplementation(async ({ texts }) => success(texts));
    await expect(client.embed(["car"])).resolves.toMatchObject({ ok: true });
    expect(embed).toHaveBeenCalledTimes(2);

    await client.embed(["bike"]);
    expect(embed).toHaveBeenCalledTimes(3);

    embed.mockImplementation(async () => ({
      ok: false as const,
      code: "provider_error" as const,
      message: "RateLimitError",
    }));
    await expect(client.embed(["car"])).resolves.toEqual({
      ok: false,
      reason: "provider_error",
      message: "RateLimitError",
    });
    await expect(client.embed(["car"])).resolves.toEqual({
      ok: false,
      reason: "unavailable",
      message: "Embeddings are paused after a recent failure",
    });
    expect(embed).toHaveBeenCalledTimes(4);
  });

  it("lets only one probe through at a time after the cooldown", async () => {
    let release!: () => void;
    const embed = jest.fn(async (_request: any): Promise<any> => {
      throw new NOUSUnavailableError();
    });
    const { client, advance } = setup(embed);
    await client.embed(["car"]);
    advance(EMBED_COOLDOWN_MS);

    embed.mockImplementation(
      ({ texts }) =>
        new Promise((resolve) => {
          release = () => resolve(success(texts));
        }),
    );
    const probe = client.embed(["car"]);
    await expect(client.embed(["bike"])).resolves.toMatchObject({
      reason: "unavailable",
    });
    release();
    await expect(probe).resolves.toMatchObject({ ok: true });
    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("a failed probe starts another cooldown", async () => {
    const embed = jest.fn(async () => ({
      ok: false as const,
      code: "provider_error" as const,
      message: "RateLimitError",
    }));
    const { client, advance } = setup(embed);
    await client.embed(["car"]);
    advance(EMBED_COOLDOWN_MS);
    await client.embed(["car"]);
    advance(EMBED_COOLDOWN_MS - 1);
    await client.embed(["car"]);
    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("reports NOUS's own codes, and not_configured cools down too", async () => {
    const embed = jest.fn(async () => ({
      ok: false as const,
      code: "not_configured" as const,
      message: "OPENAI_API_KEY is not set for NOUS",
    }));
    const { client } = setup(embed);

    await expect(client.embed(["car"])).resolves.toEqual({
      ok: false,
      reason: "not_configured",
      message: "OPENAI_API_KEY is not set for NOUS",
    });
    await expect(client.embed(["car"])).resolves.toEqual({
      ok: false,
      reason: "not_configured",
      message: "OPENAI_API_KEY is not set for NOUS",
    });
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it("keeps answering not_configured during the cooldown, without asking NOUS", async () => {
    const embed = jest.fn(
      async (_request: any): Promise<any> => ({
        ok: false as const,
        code: "not_configured" as const,
        message: "OPENAI_API_KEY is not set for NOUS",
      }),
    );
    const { client, advance } = setup(embed);
    const noKey = {
      ok: false,
      reason: "not_configured",
      message: "OPENAI_API_KEY is not set for NOUS",
    };

    await expect(client.embed(["car"])).resolves.toEqual(noKey);
    for (let i = 0; i < 76; i++) {
      await expect(client.embed(["preflight"])).resolves.toEqual(noKey);
    }
    advance(EMBED_COOLDOWN_MS - 1);
    await expect(client.embed(["car"])).resolves.toEqual(noKey);
    expect(embed).toHaveBeenCalledTimes(1);

    advance(1);
    embed.mockImplementation(async () => {
      throw new NOUSUnavailableError();
    });
    await expect(client.embed(["car"])).resolves.toMatchObject({
      reason: "unavailable",
    });
    expect(embed).toHaveBeenCalledTimes(2);
    await expect(client.embed(["car"])).resolves.toMatchObject({
      reason: "unavailable",
    });
    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("an invalid request starts no cooldown", async () => {
    const embed = jest.fn(async () => ({
      ok: false as const,
      code: "invalid" as const,
      message: "text 0 is empty",
    }));
    const { client } = setup(embed);

    await client.embed(["x"]);
    await expect(client.embed(["x"])).resolves.toMatchObject({
      reason: "invalid",
    });
    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("a thrown socket error (e.g. its 30 s timeout) is a provider_error", async () => {
    const embed = jest.fn(async () => {
      throw new Error("Request timeout for nous service");
    });
    const { client } = setup(embed);

    await expect(client.embed(["car"])).resolves.toEqual({
      ok: false,
      reason: "provider_error",
      message: "Request timeout for nous service",
    });
  });

  it("splits more texts than one request may carry and keeps their order", async () => {
    const embed = jest.fn(async ({ texts }) => ({
      ...success(texts),
      vectors: texts.map((t: string) => [Number(t)]),
      truncated: texts[0] === "0" ? [1] : [0],
    }));
    const { client } = setup(embed);
    const texts = Array.from(
      { length: EMBED_MAX_TEXTS_PER_REQUEST + 3 },
      (_, i) => String(i),
    );

    const result = await client.embed(texts);

    expect(embed).toHaveBeenCalledTimes(2);
    expect(result.ok && result.vectors.map((v) => v[0])).toEqual(
      texts.map(Number),
    );
    expect(result.ok && result.truncated).toEqual([
      1,
      EMBED_MAX_TEXTS_PER_REQUEST,
    ]);
  });

  it("refuses an empty list without asking NOUS", async () => {
    const embed = jest.fn();
    const { client } = setup(embed);
    await expect(client.embed([])).resolves.toMatchObject({
      reason: "invalid",
    });
    expect(embed).not.toHaveBeenCalled();
  });
});
