import { describe, it, expect, jest } from "@jest/globals";

import { ArchivistService, describeBatchRejection } from "./archivist.service";

const FACTS = [
  { lh_object_uid: "1", rel_type_uid: "1146", rh_object_uid: "2" },
  { lh_object_uid: "3", rel_type_uid: "1225", rh_object_uid: "4" },
];
const SCOPE = {
  visibleCollections: ["7"],
  writableCollections: ["7"],
  isAdmin: false,
};

function serviceAnswering(response: any) {
  const client = {
    submitFactBatch: jest.fn(async () => response),
  };
  return new ArchivistService(client as any);
}

describe("ArchivistService.createFactBatch", () => {
  it("returns Archivist's answer when the batch is accepted", async () => {
    const answer = {
      facts: [{ fact_uid: "2000000001" }, { fact_uid: "2000000002" }],
    };

    await expect(
      serviceAnswering(answer).createFactBatch(FACTS, SCOPE),
    ).resolves.toBe(answer);
  });

  it("throws with the reason for each rejected fact", async () => {
    const service = serviceAnswering({
      success: false,
      message: "Batch validation failed: 1 of 2 facts failed validation",
      validationErrors: [
        {
          index: 1,
          lh_object_uid: "3",
          lh_object_name: "my widget",
          rel_type_uid: "1225",
          rel_type_name: "is classified as a",
          rh_object_uid: "4",
          message: "rh object has no name",
        },
      ],
    });

    await expect(service.createFactBatch(FACTS, SCOPE)).rejects.toThrow(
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

    await expect(service.createFactBatch(FACTS, SCOPE)).rejects.toThrow(
      "Batch validation failed: Validation error: connection reset",
    );
  });

  it("throws a string error", async () => {
    await expect(
      serviceAnswering({ error: "Archivist is down" }).createFactBatch(
        FACTS,
        SCOPE,
      ),
    ).rejects.toThrow("Archivist is down");
  });

  it("throws when there is no answer", async () => {
    await expect(
      serviceAnswering(undefined).createFactBatch(FACTS, SCOPE),
    ).rejects.toThrow("Failed to create fact batch in Archivist");
  });
});

describe("ArchivistService.createFactBatch caller scope (#1102)", () => {
  it("sends the facts with Portal's description of the caller", async () => {
    const client = { submitFactBatch: jest.fn(async () => ({ facts: [] })) };

    await new ArchivistService(client as any).createFactBatch(FACTS, SCOPE);

    expect(client.submitFactBatch).toHaveBeenCalledWith({
      facts: FACTS,
      callerScope: SCOPE,
    });
  });
});

describe("describeBatchRejection", () => {
  it("falls back to a generic reason when Archivist gave none", () => {
    expect(describeBatchRejection({})).toBe("Archivist rejected the batch");
  });
});

describe("ArchivistService.getQualificationNames (#1122)", () => {
  it("names only the kind's own values, not what the kind qualifies", async () => {
    const client = {
      getQualifications: jest.fn(async () => [
        {
          lh_object_uid: "11",
          lh_object_name: "teal",
          rh_object_uid: "550003",
        },
        {
          lh_object_uid: "550003",
          lh_object_name: "colour",
          rh_object_uid: "9",
        },
      ]),
    };
    const service = new ArchivistService(client as any);

    await expect(
      service.getQualificationNames("550003", ["7"]),
    ).resolves.toEqual(["teal"]);
    expect(client.getQualifications).toHaveBeenCalledWith("550003", ["7"]);
  });
});

describe("ArchivistService.getKindValues (#1156)", () => {
  const answering = (facts: any[]) => {
    const client = { getQualifications: jest.fn(async () => facts) };
    return { client, service: new ArchivistService(client as any) };
  };

  it("lists the kind's values and what the kind is a value of, apart", async () => {
    const { client, service } = answering([
      { lh_object_uid: "12", lh_object_name: "clear", rh_object_uid: "500" },
      { lh_object_uid: "11", lh_object_name: "overcast", rh_object_uid: "500" },
      {
        lh_object_uid: "500",
        rh_object_uid: "790229",
        rh_object_name: "aspect",
      },
    ]);

    await expect(service.getKindValues("500", ["7"], 25)).resolves.toEqual({
      values: [
        { uid: "11", name: "overcast" },
        { uid: "12", name: "clear" },
      ],
      total: 2,
      valueOf: [{ uid: "790229", name: "aspect" }],
    });
    expect(client.getQualifications).toHaveBeenCalledWith("500", ["7"]);
  });

  it("shows the first ones, lowest UID first, and counts all", async () => {
    // UID order, not text order: "1000" and "999" come after "200" (#31)
    const facts = ["999", "30", "1000", "200", "30"].map((uid) => ({
      lh_object_uid: uid,
      lh_object_name: `v${uid}`,
      rh_object_uid: "500",
    }));
    const { service } = answering(facts);

    const { values, total } = await service.getKindValues("500", ["7"], 2);
    expect(values).toEqual([
      { uid: "30", name: "v30" },
      { uid: "200", name: "v200" },
    ]);
    expect(total).toBe(4);
  });

  it("is empty for a kind with no values", async () => {
    const { service } = answering([]);
    await expect(service.getKindValues("500", ["7"], 25)).resolves.toEqual({
      values: [],
      total: 0,
      valueOf: [],
    });
  });
});

describe("ArchivistService.getAncestors", () => {
  const answering = (response: any) =>
    new ArchivistService({
      getSpecializationHierarchy: jest.fn(async () => response),
    } as any);
  const hierarchy = { entities: [{ uid: "10" }, { uid: "20" }, { uid: "30" }] };

  it("reads the hierarchy's entities and leaves the kind itself out", async () => {
    await expect(
      answering(hierarchy).getAncestors("10", ["7"]),
    ).resolves.toEqual(["20", "30"]);
  });

  it("reads them from an enveloped answer too", async () => {
    await expect(
      answering({ data: hierarchy }).getAncestors("10", ["7"]),
    ).resolves.toEqual(["20", "30"]);
  });
});
