import { describe, it, expect } from "@jest/globals";

import { DefinitionWriteHandlers } from "../definition/write.handlers";
import { DefinitionReadHandlers } from "../definition/read.handlers";
import { UtilityHandlers } from "../utility.handlers";

// Error responses must carry the message as a string: Portal's
// BaseWebSocketClient does `new Error(response.error)`, so an object
// reaches the user as "[object Object]" (#1101).

const client = {} as any;

function writeHandlers(overrides: {
  validateModel?: (model: any) => Promise<any>;
  persistFacts?: (...args: any[]) => Promise<any>;
}) {
  const modelValidator = {
    validateModel:
      overrides.validateModel ??
      (async () => ({ valid: true, errors: [], warnings: [] })),
  };
  const orchestration = {
    previewModel: async () => ({ facts: [] }),
    persistFacts:
      overrides.persistFacts ?? (async () => ({ facts: [], factIds: [] })),
  };
  return new DefinitionWriteHandlers(
    modelValidator as any,
    orchestration as any,
  );
}

describe("Clarity2 error responses", () => {
  it("preview validation failure lists each validation error in a string", async () => {
    const handlers = writeHandlers({
      validateModel: async () => ({
        valid: false,
        errors: ["Supertype is required", "Definition is required"],
        warnings: [],
      }),
    });

    const response: any = await handlers.handlePreviewModel(client, {
      id: "m1",
      payload: { model: { name: "widget" }, visibleCollections: ["500"] },
    });

    expect(response.success).toBe(false);
    expect(typeof response.error).toBe("string");
    expect(response.error).toContain("Supertype is required");
    expect(response.error).toContain("Definition is required");
  });

  it("a thrown error is sent as its message, without the stack", async () => {
    const handlers = writeHandlers({
      persistFacts: async () => {
        throw new Error(
          "fact 1 (widget / is a specialization of / thing): no such kind",
        );
      },
    });

    const response: any = await handlers.handlePersistFacts(client, {
      id: "m2",
      payload: {
        facts: [
          { lh_object_uid: "1", rel_type_uid: "1146", rh_object_uid: "2" },
        ],
      },
    });

    expect(response).toEqual({
      id: "m2",
      type: "response",
      success: false,
      error: "fact 1 (widget / is a specialization of / thing): no such kind",
    });
  });

  // Persisting answers the requester only: no event goes to other sockets
  // (#1317), so a client without `broadcast` is enough.
  it("persist-facts answers with what was written and emits nothing", async () => {
    const fact = {
      lh_object_uid: "1",
      rel_type_uid: "1146",
      rh_object_uid: "2",
    };
    const handlers = writeHandlers({
      persistFacts: async () => ({
        facts: [{ ...fact, fact_uid: "5" }],
        factIds: [5],
        collection: "Benson's Facts",
      }),
    });

    const response: any = await handlers.handlePersistFacts(client, {
      id: "m5",
      payload: { facts: [fact] },
    });

    expect(response).toEqual({
      id: "m5",
      type: "response",
      success: true,
      data: {
        facts: [{ ...fact, fact_uid: "5" }],
        factIds: [5],
        collection: "Benson's Facts",
      },
    });
  });

  it("read handlers send a string error", async () => {
    const handlers = new DefinitionReadHandlers(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

    const response: any = await handlers.handleModelGet(client, {
      id: "m3",
      payload: {},
    });

    expect(response.success).toBe(false);
    expect(response.error).toBe(
      "A UID (text: digits, or # and a number) is required for MODEL_GET",
    );
  });

  it("utility handlers send a string error", () => {
    const handlers = new UtilityHandlers();

    const response = (handlers as any).createErrorResponse(
      "m4",
      new Error("boom"),
    );

    expect(response.error).toBe("boom");
  });
});
