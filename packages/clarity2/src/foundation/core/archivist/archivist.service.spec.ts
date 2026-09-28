import { describe, it, expect, jest } from "@jest/globals";

import { ArchivistService, describeBatchRejection } from "./archivist.service";

const FACTS = [
  { lh_object_uid: 1, rel_type_uid: 1146, rh_object_uid: 2 },
  { lh_object_uid: 3, rel_type_uid: 1225, rh_object_uid: 4 },
];

function serviceAnswering(response: any) {
  const client = {
    submitFactBatch: jest.fn(async () => response),
  };
  return new ArchivistService(client as any);
}

describe("ArchivistService.createFactBatch", () => {
  it("returns Archivist's answer when the batch is accepted", async () => {
    const answer = {
      facts: [{ fact_uid: 2000000001 }, { fact_uid: 2000000002 }],
    };

    await expect(serviceAnswering(answer).createFactBatch(FACTS)).resolves.toBe(
      answer,
    );
  });

  it("throws with the reason for each rejected fact", async () => {
    const service = serviceAnswering({
      success: false,
      message: "Batch validation failed: 1 of 2 facts failed validation",
      validationErrors: [
        {
          index: 1,
          lh_object_uid: 3,
          lh_object_name: "my widget",
          rel_type_uid: 1225,
          rel_type_name: "is classified as a",
          rh_object_uid: 4,
          message: "rh object has no name",
        },
      ],
    });

    await expect(service.createFactBatch(FACTS)).rejects.toThrow(
      "Batch validation failed: 1 of 2 facts failed validation\n" +
        "fact 2 (my widget / is classified as a / 4): rh object has no name",
    );
  });

  it("throws Archivist's message when the validator itself failed", async () => {
    const service = serviceAnswering({
      success: false,
      message: "Batch validation failed: Validation error: connection reset",
      validationErrors: [],
    });

    await expect(service.createFactBatch(FACTS)).rejects.toThrow(
      "Batch validation failed: Validation error: connection reset",
    );
  });

  it("throws a string error", async () => {
    await expect(
      serviceAnswering({ error: "Archivist is down" }).createFactBatch(FACTS),
    ).rejects.toThrow("Archivist is down");
  });

  it("throws when there is no answer", async () => {
    await expect(
      serviceAnswering(undefined).createFactBatch(FACTS),
    ).rejects.toThrow("Failed to create fact batch in Archivist");
  });
});

describe("describeBatchRejection", () => {
  it("falls back to a generic reason when Archivist gave none", () => {
    expect(describeBatchRejection({})).toBe("Archivist rejected the batch");
  });
});
