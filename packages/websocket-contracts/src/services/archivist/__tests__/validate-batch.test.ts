import {
  FactActions,
  FactValidateBatchMessageSchema,
  FactValidateBatchResultSchema,
} from "../facts";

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

  it("accepts preview facts without a fact_uid and asks for no caller scope", () => {
    expect(
      FactValidateBatchMessageSchema.safeParse({ facts: [fact] }).success,
    ).toBe(true);
  });

  it("refuses a payload without a facts array", () => {
    expect(
      FactValidateBatchMessageSchema.safeParse({ facts: fact }).success,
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
