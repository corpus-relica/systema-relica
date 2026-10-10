import { FactService } from "../fact.service";

/**
 * The one check behind fact:submitBatch, the fact:validateBatch dry run
 * (#1105) and the method dry runs' verdict (#1265).
 */
describe("FactService.checkBatch", () => {
  const names: Record<number, string> = {
    730044: "physical object",
    1146: "is a specialization of",
  };

  let validate: jest.Mock;
  let service: FactService;

  // A new kind (temporary UID 1) with its supertype; rh name left blank.
  const draft = () => ({
    lh_object_uid: 1,
    lh_object_name: "teapot",
    rel_type_uid: 1146,
    rh_object_uid: 730044,
    collection_uid: 500,
  });

  beforeEach(() => {
    validate = jest.fn().mockResolvedValue({ isValid: true });
    service = new FactService(
      { execQuery: jest.fn(async () => []) } as any,
      {
        getNames: jest.fn(async (uid: number) =>
          names[uid] ? [names[uid]] : [],
        ),
      } as any,
      { allDescendantsOf: jest.fn(async () => []) } as any,
      {} as any,
      {} as any,
      { simpleValidateBinaryFact: validate } as any,
      {} as any,
    );
  });

  it("fills in missing names from UIDs before validating", async () => {
    const facts = [draft()];
    await expect(service.checkBatch(facts)).resolves.toEqual({
      valid: true,
      validationErrors: [],
    });
    expect(validate.mock.calls[0][0]).toMatchObject({
      lh_object_name: "teapot",
      rel_type_name: "is a specialization of",
      rh_object_name: "physical object",
    });
    // In place: callers that must keep their facts pass copies.
    expect(facts[0]).toHaveProperty("rh_object_name", "physical object");
  });

  it("reports each failing fact by its index", async () => {
    validate.mockResolvedValueOnce({ isValid: true }).mockResolvedValueOnce({
      isValid: false,
      field: "rh",
      expected: "physical object",
      actual: "pot",
      message: "name mismatch",
    });

    const result = await service.checkBatch([draft(), draft()]);

    expect(result).toEqual({
      valid: false,
      message: "Batch validation failed: 1 of 2 facts failed validation",
      validationErrors: [
        expect.objectContaining({
          index: 1,
          lh_object_uid: 1,
          rel_type_uid: 1146,
          field: "rh",
          expected: "physical object",
          actual: "pot",
          message: "name mismatch",
        }),
      ],
    });
  });

  it("makes a fact that throws that fact's error, not the batch's (#1265)", async () => {
    validate
      .mockRejectedValueOnce(new Error("no required role"))
      .mockResolvedValueOnce({ isValid: true });

    const result = await service.checkBatch([draft(), draft()]);

    expect(result.valid).toBe(false);
    expect(result.validationErrors).toEqual([
      expect.objectContaining({
        index: 0,
        field: "general",
        message: "Validation error: no required role",
      }),
    ]);
  });
});
