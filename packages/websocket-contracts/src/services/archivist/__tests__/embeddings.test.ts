import {
  EmbeddingActions,
  EmbeddingBackfillPayloadSchema,
  EmbeddingBackfillStatusSchema,
} from "../embeddings";

describe("embeddings backfill contract (#963)", () => {
  it("names the actions", () => {
    expect(EmbeddingActions.BACKFILL_START).toBe("embeddings:backfill-start");
    expect(EmbeddingActions.BACKFILL_STATUS).toBe("embeddings:backfill-status");
  });

  it.each([
    [{}],
    [{ force: true }],
    [{ collectionUid: "1000000000" }],
    [{ uids: ["730044", "40018"], force: false }],
  ])("accepts %j", (payload) => {
    expect(EmbeddingBackfillPayloadSchema.safeParse(payload).success).toBe(
      true,
    );
  });

  it.each([
    [{ uids: ["1"], collectionUid: "2" }],
    [{ uids: [] }],
    [{ uids: [0] }],
    [{ collectionUid: -1 }],
  ])("refuses %j", (payload) => {
    expect(EmbeddingBackfillPayloadSchema.safeParse(payload).success).toBe(
      false,
    );
  });

  it("accepts a waiting status", () => {
    const status = {
      status: "waiting",
      scope: { kind: "all", force: false },
      phase: "embedding",
      total: 26676,
      done: 512,
      progress: 2,
      embedded: 512,
      skipped: 0,
      excluded: 0,
      failed: 0,
      truncated: 0,
      pruned: 0,
      model: "openai/text-embedding-3-large@1536",
      waitingSince: new Date().toISOString(),
      startedAt: new Date().toISOString(),
    };
    expect(EmbeddingBackfillStatusSchema.safeParse(status).success).toBe(true);
  });
});
