import { describe, it, expect, jest } from "@jest/globals";
import {
  CREATE_DENIED_MESSAGE,
  SUBMIT_UNCERTAIN_MESSAGE,
} from "@relica/websocket-contracts";

import { FactOrchestrationService } from "../fact-orchestration.service";
import { ArchivistService } from "../../foundation/core/archivist/archivist.service";

// #1261: one payload previewed, checked and written here. Refusals,
// writes and uncertain writes are all answered as data.

const facts = [
  {
    lh_object_uid: "1",
    lh_object_name: "VW Golf",
    rel_type_uid: "1981",
    rel_type_name: "is a synonym of",
    rh_object_uid: "1",
    rh_object_name: "Golf",
    collection_uid: "1000006985",
  },
];
const SCOPE = {
  visibleCollections: ["1000006985", "1049"],
  writableCollections: ["1000006985"],
  defaultCollectionId: "1000006985",
  isAdmin: false,
};
const CALLER = {
  visibleCollections: ["1000006985", "1049"],
  callerScope: SCOPE,
  author: "benson",
};

function orchestration(
  options: {
    errors?: string[];
    generated?: any[];
    verdict?: () => Promise<any>;
    submit?: (batch: any) => Promise<any>;
    connected?: boolean;
    writer?: boolean;
  } = {},
) {
  const client = {
    validateFactBatch: jest.fn(
      options.verdict ?? (async () => ({ valid: true, validationErrors: [] })),
    ),
    submitFactBatch: jest.fn(
      options.submit ??
        (async ({ facts: batch }: any) => ({
          success: true,
          facts: batch.map((f: any, i: number) => ({
            ...f,
            // Archivist answers bigints as text.
            fact_uid: String(2000000001 + i),
          })),
        })),
    ),
    isConnected: jest.fn(() => options.connected ?? true),
  };
  const archivist = new ArchivistService(client as any);
  const generator = {
    canHandle: () => options.writer ?? true,
    checkModel: async () => ({
      valid: !options.errors?.length,
      errors: options.errors ?? [],
      warnings: [],
    }),
    validateModel: () => ({ valid: true, errors: [], warnings: [] }),
    generateFacts: async () => options.generated ?? facts,
  };
  const service = new FactOrchestrationService(
    archivist,
    { detectModelType: () => "name" } as any,
    {} as any,
    generator as any,
  );
  return { service, client };
}

const model = {
  modelType: "name",
  thing: "1",
  relation: "1981",
  name: "VW Golf",
};

describe("FactOrchestrationService.submitModel (#1261)", () => {
  it("writes the previewed facts as one batch, stamped with the author", async () => {
    const { service, client } = orchestration();

    const result = await service.submitModel(model, CALLER);

    expect(client.submitFactBatch).toHaveBeenCalledWith({
      facts: [{ ...facts[0], author: "benson" }],
      callerScope: SCOPE,
    });
    expect(result).toMatchObject({
      success: true,
      outcome: "written",
      factIds: ["2000000001"],
      preview: { modelType: "name", facts },
    });
  });

  it("writes a fact with no collection to the caller's default, never global", async () => {
    const { collection_uid: _none, ...noCollection } = facts[0];
    const { service, client } = orchestration({ generated: [noCollection] });

    await service.submitModel(model, CALLER);

    expect(client.submitFactBatch).toHaveBeenCalledWith({
      facts: [
        { ...noCollection, author: "benson", collection_uid: "1000006985" },
      ],
      callerScope: SCOPE,
    });
  });

  it("refuses with the payload's errors and writes nothing", async () => {
    const { service, client } = orchestration({
      errors: ["Pick the kind of name."],
    });

    const result = await service.submitModel(model, CALLER);

    expect(result).toMatchObject({
      success: false,
      outcome: "refused",
      reasons: ["Pick the kind of name."],
    });
    expect(client.submitFactBatch).not.toHaveBeenCalled();
  });

  it("refuses with Archivist's per-fact reasons when its dry run rejects", async () => {
    const { service, client } = orchestration({
      verdict: async () => ({
        valid: false,
        message: "Batch validation failed: 1 of 1 facts failed validation",
        validationErrors: [
          {
            index: 0,
            lh_object_name: "VW Golf",
            rel_type_name: "is a synonym of",
            rh_object_name: "Golf",
            message: "name mismatch",
          },
        ],
      }),
    });

    const result = await service.submitModel(model, CALLER);

    expect(result).toMatchObject({
      outcome: "refused",
      reasons: [
        "Batch validation failed: 1 of 1 facts failed validation",
        "fact 1 (VW Golf / is a synonym of / Golf): name mismatch",
      ],
    });
    expect(client.submitFactBatch).not.toHaveBeenCalled();
  });

  it("writes when the dry run couldn't run: Archivist decides at write", async () => {
    const { service, client } = orchestration({
      verdict: async () => Promise.reject(new Error("timeout")),
    });

    const result = await service.submitModel(model, CALLER);

    expect(result.outcome).toBe("written");
    expect(client.submitFactBatch).toHaveBeenCalled();
  });

  it("refuses when there is nothing to write", async () => {
    const { service } = orchestration({ generated: [] });

    await expect(service.submitModel(model, CALLER)).resolves.toMatchObject({
      outcome: "refused",
      reasons: ["There is nothing to write"],
    });
  });

  it("refuses a model no writer handles, instead of writing stub facts", async () => {
    const { service, client } = orchestration({ writer: false });

    await expect(service.submitModel(model, CALLER)).resolves.toMatchObject({
      outcome: "refused",
      reasons: ["No form writes a name model"],
    });
    expect(client.validateFactBatch).not.toHaveBeenCalled();
  });

  it("writes with the key of the preview the caller saw, refuses with another", async () => {
    const { service } = orchestration();
    const { key } = await service.previewModel(model, ["1000006985"]);

    await expect(
      service.submitModel(model, { ...CALLER, previewKey: key }),
    ).resolves.toMatchObject({ outcome: "written" });

    const { service: changed, client } = orchestration({
      generated: [{ ...facts[0], rh_object_name: "Golf GTI" }],
    });
    await expect(
      changed.submitModel(model, { ...CALLER, previewKey: key }),
    ).resolves.toMatchObject({
      outcome: "refused",
      reasons: [
        "What this would write changed since you reviewed it: preview it again",
      ],
    });
    expect(client.submitFactBatch).not.toHaveBeenCalled();
  });

  it("refuses at once when Archivist isn't connected, never queueing", async () => {
    const { service, client } = orchestration({ connected: false });

    await expect(service.submitModel(model, CALLER)).resolves.toMatchObject({
      outcome: "refused",
      reasons: ["Archivist isn't connected. Try again."],
    });
    expect(client.validateFactBatch).not.toHaveBeenCalled();
    expect(client.submitFactBatch).not.toHaveBeenCalled();
  });

  it("answers uncertain when the write times out", async () => {
    const { service } = orchestration({
      submit: async () =>
        Promise.reject(new Error("Request timeout for archivist service")),
    });

    await expect(service.submitModel(model, CALLER)).resolves.toEqual({
      success: false,
      outcome: "uncertain",
      message: SUBMIT_UNCERTAIN_MESSAGE,
    });
  });

  it("refuses with Archivist's reasons when it rejects the batch at write", async () => {
    const { service } = orchestration({
      submit: async () => ({
        success: false,
        message: "Batch validation failed: 1 of 1 facts failed validation",
        validationErrors: [
          {
            index: 0,
            lh_object_name: "VW Golf",
            rel_type_name: "is a synonym of",
            rh_object_name: "Golf",
            message: "role not playable",
          },
        ],
      }),
    });

    await expect(service.submitModel(model, CALLER)).resolves.toMatchObject({
      outcome: "refused",
      reasons: [
        "Batch validation failed: 1 of 1 facts failed validation",
        "fact 1 (VW Golf / is a synonym of / Golf): role not playable",
      ],
    });
  });

  it("passes Archivist's denial of the caller on as an error", async () => {
    const { service } = orchestration({
      submit: async () => Promise.reject(new Error(CREATE_DENIED_MESSAGE)),
    });

    await expect(service.submitModel(model, CALLER)).rejects.toThrow(
      CREATE_DENIED_MESSAGE,
    );
  });
});
