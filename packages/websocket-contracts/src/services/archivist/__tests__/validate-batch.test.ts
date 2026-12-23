import {
  FactActions,
  FactValidateBatchMessageSchema,
  FactValidateBatchResultSchema,
  FactValidateRequestSchema,
} from "../facts";
import {
  isDenialMessage,
  isUnavailableMessage,
  unavailableMessage,
} from "../delete-scope";

describe("fact:validateBatch contract (#1105)", () => {
  const fact = {
    lh_object_uid: "1",
    lh_object_name: "teapot",
    rel_type_uid: "1146",
    rel_type_name: "is a specialization of",
    rh_object_uid: "730044",
    rh_object_name: "physical object",
  };

  it("is a fact action", () => {
    expect(FactActions.VALIDATE_BATCH).toBe("fact:validateBatch");
  });

  it("accepts preview facts without a fact_uid, with the caller's collections", () => {
    for (const visibleCollections of [["500"], []]) {
      expect(
        FactValidateBatchMessageSchema.safeParse({
          facts: [fact],
          visibleCollections,
        }).success,
      ).toBe(true);
    }
  });

  it("refuses a request that lists no collections, one fact or many", () => {
    expect(
      FactValidateBatchMessageSchema.safeParse({ facts: [fact] }).success,
    ).toBe(false);
    const { payload } = FactValidateRequestSchema.shape;
    expect(payload.safeParse(fact).success).toBe(false);
    expect(payload.safeParse({ ...fact, visibleCollections: [] }).success).toBe(
      true,
    );
  });

  it("refuses a payload without a facts array", () => {
    expect(
      FactValidateBatchMessageSchema.safeParse({
        facts: fact,
        visibleCollections: [],
      }).success,
    ).toBe(false);
    expect(FactValidateBatchMessageSchema.safeParse({}).success).toBe(false);
  });

  it("reports per-fact errors by index, like fact:submitBatch", () => {
    const parsed = FactValidateBatchResultSchema.safeParse({
      valid: false,
      message: "Batch validation failed: 1 of 2 facts invalid",
      validationErrors: [{ index: 1, field: "rh", message: "name mismatch" }],
    });
    expect(parsed.success).toBe(true);
  });

  it("always carries a validationErrors list", () => {
    expect(
      FactValidateBatchResultSchema.safeParse({ valid: true }).success,
    ).toBe(false);
    expect(
      FactValidateBatchResultSchema.safeParse({
        valid: true,
        validationErrors: [],
      }).success,
    ).toBe(true);
  });
});

describe("the refusal of a thing the caller can't see (#190)", () => {
  it("names only the UID, is recognised, and is no denial", () => {
    for (const uid of ["1000000001", "#34E-1"]) {
      const message = unavailableMessage(uid);
      expect(message).toBe(`${uid} is unavailable`);
      expect(isUnavailableMessage(message)).toBe(true);
      expect(isDenialMessage(message)).toBe(false);
    }
  });

  it("isn't mistaken for a service that is down", () => {
    for (const message of [
      "Archivist is unavailable",
      "1000000001 is unavailable now",
      undefined,
    ]) {
      expect(isUnavailableMessage(message)).toBe(false);
    }
  });
});
