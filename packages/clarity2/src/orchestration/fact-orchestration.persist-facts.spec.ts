import { describe, it, expect, jest } from "@jest/globals";

import { FactOrchestrationService } from "./fact-orchestration.service";

const FACTS = [{ lh_object_uid: 1, rel_type_uid: 1146, rh_object_uid: 2 }];

function serviceWith(createFactBatch: (...args: any[]) => Promise<any>) {
  return new FactOrchestrationService(
    { createFactBatch: jest.fn(createFactBatch) } as any,
    {} as any,
    {} as any,
    {} as any,
  );
}

describe("FactOrchestrationService.persistFacts", () => {
  it("returns the persisted facts and their UIDs", async () => {
    const service = serviceWith(async () => ({
      facts: [
        {
          fact_uid: 2000000001,
          lh_object_uid: 1,
          rel_type_uid: 1146,
          rh_object_uid: 2,
          collection_uid: 7,
          collection_name: "Marc's Facts",
        },
      ],
    }));

    const result = await service.persistFacts(FACTS);

    expect(result.factIds).toEqual([2000000001]);
    expect(result.collection).toBe("Marc's Facts");
  });

  it("passes Archivist's rejection reasons through unchanged", async () => {
    const reason =
      "Batch validation failed: 1 of 1 facts failed validation\n" +
      "fact 1 (widget / is a specialization of / thing): no such kind";
    const service = serviceWith(async () => {
      throw new Error(reason);
    });

    await expect(service.persistFacts(FACTS)).rejects.toThrow(
      new Error(reason),
    );
  });
});
