import { describe, it, expect, jest } from "@jest/globals";

import { FactOrchestrationService } from "../fact-orchestration.service";
import { ArchivistService } from "../../foundation/core/archivist/archivist.service";

// #1105: a preview carries Archivist's verdict on its facts (fact:validateBatch,
// nothing written). Clarity2 copies none of Archivist's checks, and a check
// that can't run never fails the preview.

const facts = [
  {
    lh_object_uid: "1",
    lh_object_name: "sports car",
    rel_type_uid: "1146",
    rh_object_uid: "40018",
    rh_object_name: "car",
  },
  {
    lh_object_uid: "1",
    lh_object_name: "sports car",
    rel_type_uid: "1146",
    rh_object_uid: "730044",
    rh_object_name: "not its name",
  },
];

function orchestration(
  validateFactBatch: (facts: any[]) => Promise<any>,
  generated: any[] = facts,
) {
  const client = { validateFactBatch: jest.fn(validateFactBatch) };
  const archivist = new ArchivistService(client as any);
  const generator = {
    canHandle: () => true,
    validateModel: () => ({ valid: true, errors: [], warnings: [] }),
    generateFacts: async () => generated,
  };
  const service = new FactOrchestrationService(
    archivist,
    { detectModelType: () => "kind-of-physical-object" } as any,
    {} as any,
    generator as any,
  );
  return { service, client };
}

describe("Clarity2 preview fact check (#1105)", () => {
  it("asks Archivist about exactly the previewed facts", async () => {
    const { service, client } = orchestration(async () => ({
      valid: true,
      validationErrors: [],
    }));

    const preview = await service.previewModel({ name: "sports car" }, ["500"]);

    expect(client.validateFactBatch).toHaveBeenCalledWith(facts, ["500"]); // duplicates in the caller's view (#810)
    expect(preview.facts).toBe(facts);
    expect(preview.factCheck).toEqual({
      status: "checked",
      valid: true,
      message: undefined,
      validationErrors: [],
    });
  });

  it("carries Archivist's per-fact rejections, indexed into the facts", async () => {
    const errors = [{ index: 1, field: "rh", message: "name mismatch" }];
    const { service } = orchestration(async () => ({
      valid: false,
      message: "Batch validation failed: 1 of 2 facts failed validation",
      validationErrors: errors,
    }));

    const preview = await service.previewModel({ name: "sports car" }, ["500"]);

    expect(preview.factCheck).toEqual({
      status: "checked",
      valid: false,
      message: "Batch validation failed: 1 of 2 facts failed validation",
      validationErrors: errors,
    });
  });

  it.each([
    ["Archivist fails", async () => Promise.reject(new Error("timeout"))],
    ["Archivist gives no verdict", async () => undefined],
  ])("still previews when %s, marked unavailable", async (_, answer) => {
    const { service } = orchestration(answer as any);

    const preview = await service.previewModel({ name: "sports car" }, ["500"]);

    expect(preview.facts).toBe(facts);
    expect(preview.factCheck).toMatchObject({
      status: "unavailable",
      validationErrors: [],
    });
  });

  it("doesn't ask about an empty preview", async () => {
    const { service, client } = orchestration(async () => ({}), []);

    const preview = await service.previewModel({ name: "" }, ["500"]);

    expect(client.validateFactBatch).not.toHaveBeenCalled();
    expect(preview.factCheck).toBeUndefined();
  });
});

// #1110: a writer that can check a model's content against Archivist does so
// in the caller's collections, and its verdict is the preview's validation.
describe("Clarity2 preview content checks (#1110)", () => {
  it("takes the writer's checkModel verdict over validateModel", async () => {
    const verdict = {
      valid: false,
      errors: ["Pick a supertype."],
      warnings: [],
    };
    const generator = {
      canHandle: () => true,
      validateModel: jest.fn(() => ({ valid: true, errors: [], warnings: [] })),
      checkModel: jest.fn(async () => verdict),
      generateFacts: async () => facts,
    };
    const service = new FactOrchestrationService(
      new ArchivistService({
        validateFactBatch: async () => ({ valid: true, validationErrors: [] }),
      } as any),
      { detectModelType: () => "kind-of-physical-object" } as any,
      {} as any,
      generator as any,
    );

    const preview = await service.previewModel({ name: "red car" }, ["500"]);

    expect(generator.checkModel).toHaveBeenCalledWith(
      { name: "red car" },
      { visibleCollections: ["500"] },
    );
    expect(generator.validateModel).not.toHaveBeenCalled();
    expect(preview.validation).toEqual(verdict);
  });
});
