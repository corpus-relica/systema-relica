import { EMBED_COOLDOWN_MS } from "../../embedding/embedding-client.service";
import { EMBEDDING_DIMENSIONS } from "../../embedding/embed-sync";
import { QueryEmbedder, SLOW_IN_A_ROW } from "../query-embedder.service";

const MODEL = "openai/text-embedding-3-large@1536";
const vectorFor = (text: string) =>
  new Array(EMBEDDING_DIMENSIONS).fill(text.length / 100);

/** A fake EmbeddingClient: answers at once unless told to hold. */
function setup() {
  const asked: string[] = [];
  const held: Array<() => void> = [];
  let hold = false;
  let model = MODEL;
  let answer: any = null;
  const client = {
    embed: jest.fn(async (texts: string[], inputType: string) => {
      expect(inputType).toBe("query");
      asked.push(texts[0]);
      if (hold) await new Promise<void>((resolve) => held.push(resolve));
      return (
        answer ?? {
          ok: true,
          vectors: [vectorFor(texts[0])],
          model,
          dimensions: EMBEDDING_DIMENSIONS,
          truncated: [],
        }
      );
    }),
  };
  const embedder = new QueryEmbedder(client as any);
  let clock = 1_000_000;
  embedder.now = () => clock;
  embedder.deadlineMs = 20;
  return {
    embedder,
    asked,
    advance: (ms: number) => (clock += ms),
    holdAnswers: (on: boolean) => (hold = on),
    release: async () => {
      held.splice(0).forEach((resolve) => resolve());
      await new Promise((resolve) => setImmediate(resolve));
    },
    answerWith: (a: any) => (answer = a),
    useModel: (m: string) => (model = m),
  };
}

// #965: a search term's vector, cached, never waited on for long.
describe("QueryEmbedder (#965)", () => {
  it("returns the term's vector and the model that made it", async () => {
    const { embedder } = setup();
    await expect(embedder.vectorOf("passenger")).resolves.toEqual({
      ok: true,
      vector: vectorFor("passenger"),
      model: MODEL,
    });
  });

  it("asks NOUS once per term, spaces tidied", async () => {
    const { embedder, asked } = setup();
    await embedder.vectorOf("hollow  container ");
    await embedder.vectorOf("hollow container");
    expect(asked).toEqual(["hollow container"]);
  });

  it("joins a call already on the way for the same term", async () => {
    const { embedder, asked, holdAnswers, release } = setup();
    embedder.deadlineMs = 1000;
    holdAnswers(true);
    const first = embedder.vectorOf("worker");
    const second = embedder.vectorOf("worker");
    await new Promise((resolve) => setImmediate(resolve));
    await release();
    expect((await first).ok).toBe(true);
    expect((await second).ok).toBe(true);
    expect(asked).toEqual(["worker"]);
  });

  it("forgets the least recently used term beyond its capacity", async () => {
    const { embedder, asked } = setup();
    embedder.capacity = 2;
    await embedder.vectorOf("a car");
    await embedder.vectorOf("a bus");
    await embedder.vectorOf("a car"); // used again: the bus is now oldest
    await embedder.vectorOf("a van");
    await embedder.vectorOf("a car");
    await embedder.vectorOf("a bus");
    expect(asked).toEqual(["a car", "a bus", "a van", "a bus"]);
  });

  it("drops kept vectors when NOUS answers with another model", async () => {
    const { embedder, asked, useModel } = setup();
    await embedder.vectorOf("clinic");
    useModel("openai/text-embedding-3-large@3072");
    await embedder.vectorOf("hospital");
    await embedder.vectorOf("clinic");
    expect(asked).toEqual(["clinic", "hospital", "clinic"]);
  });

  it("answers slow when the vector is late, and keeps it for the next search", async () => {
    const { embedder, asked, holdAnswers, release } = setup();
    holdAnswers(true);
    await expect(embedder.vectorOf("instructor")).resolves.toMatchObject({
      ok: false,
      why: "slow",
    });
    holdAnswers(false);
    await release();
    await expect(embedder.vectorOf("instructor")).resolves.toMatchObject({
      ok: true,
    });
    expect(asked).toEqual(["instructor"]);
  });

  it(`pauses meaning search after ${SLOW_IN_A_ROW} slow answers in a row, not before`, async () => {
    const { embedder, asked, holdAnswers, release, advance } = setup();
    holdAnswers(true);
    for (let i = 1; i < SLOW_IN_A_ROW; i++) {
      await embedder.vectorOf(`slow ${i}`);
    }
    holdAnswers(false);
    await release();
    await expect(embedder.vectorOf("quick")).resolves.toMatchObject({
      ok: true,
    }); // an answer in time resets the count

    holdAnswers(true);
    for (let i = 0; i < SLOW_IN_A_ROW; i++) {
      await embedder.vectorOf(`slower ${i}`);
    }
    const before = asked.length;
    await expect(embedder.vectorOf("paused")).resolves.toMatchObject({
      ok: false,
      why: "paused",
    });
    expect(asked).toHaveLength(before);

    holdAnswers(false);
    await release();
    advance(EMBED_COOLDOWN_MS);
    await expect(embedder.vectorOf("back")).resolves.toMatchObject({
      ok: true,
    });
  });

  it("answers failed, without keeping anything, when NOUS can't embed", async () => {
    const { embedder, asked, answerWith } = setup();
    answerWith({ ok: false, reason: "unavailable", message: "down" });
    await expect(embedder.vectorOf("rain")).resolves.toEqual({
      ok: false,
      why: "failed",
      message: "down",
    });
    answerWith(null);
    await embedder.vectorOf("rain");
    expect(asked).toEqual(["rain", "rain"]);
  });

  it("refuses a vector of another size", async () => {
    const { embedder, answerWith } = setup();
    answerWith({
      ok: true,
      vectors: [[0.6, 0.8]],
      model: MODEL,
      dimensions: 2,
      truncated: [],
    });
    await expect(embedder.vectorOf("fee")).resolves.toMatchObject({
      ok: false,
      why: "failed",
    });
  });
});
