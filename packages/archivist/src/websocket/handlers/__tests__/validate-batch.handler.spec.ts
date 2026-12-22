import { FactHandlers } from "../fact.handlers";

/**
 * #1105: fact:validateBatch is a dry run of fact:submitBatch's check. Both
 * run FactService.checkBatch (the name fill-in and validation, pinned in
 * fact/__tests__/check-batch.spec.ts); the dry run hands it copies, needs no
 * caller scope and never writes.
 */
describe("FactHandlers.handleFactValidateBatch (#1105)", () => {
  const scope = {
    visibleCollections: ["500"],
    writableCollections: ["500"],
    isAdmin: false,
  };

  let factService: Record<
    "assertCreatesAllowed" | "checkBatch" | "submitBinaryFacts",
    jest.Mock
  >;
  let handlers: FactHandlers;

  // A new kind (temporary UID 1) with its supertype; rh name left blank.
  const draft = () => ({
    lh_object_uid: "1",
    lh_object_name: "teapot",
    rel_type_uid: "1146",
    rh_object_uid: "730044",
    collection_uid: "500",
  });

  beforeEach(() => {
    factService = {
      assertCreatesAllowed: jest.fn(async () => undefined),
      checkBatch: jest
        .fn()
        .mockResolvedValue({ valid: true, validationErrors: [] }),
      submitBinaryFacts: jest.fn().mockResolvedValue({ facts: [] }),
    };
    handlers = new FactHandlers(factService as any, {} as any);
  });

  it("validates without writing, and needs no caller scope", async () => {
    await expect(
      handlers.handleFactValidateBatch({ facts: [draft()] }, {} as any),
    ).resolves.toEqual({ valid: true, validationErrors: [] });
    expect(factService.checkBatch).toHaveBeenCalledTimes(1);
    expect(factService.submitBinaryFacts).not.toHaveBeenCalled();
  });

  it("checks the same facts as submit, as copies", async () => {
    const dryRun = [draft()];
    await handlers.handleFactValidateBatch({ facts: dryRun }, {} as any);
    await handlers.handleFactSubmitBatch(
      { facts: [draft()], callerScope: scope },
      {} as any,
    );

    const [validated] = factService.checkBatch.mock.calls[0];
    const [submitted] = factService.checkBatch.mock.calls[1];
    expect(validated).toEqual(submitted);
    expect(validated[0]).not.toBe(dryRun[0]);
  });

  it("reports a rejection as data, in submit’s words", async () => {
    const rejection = {
      valid: false,
      message: "Batch validation failed: 1 of 1 facts failed validation",
      validationErrors: [{ index: 0, field: "rh", message: "name mismatch" }],
    };
    factService.checkBatch.mockResolvedValue(rejection);

    const dryRun = await handlers.handleFactValidateBatch(
      { facts: [draft()] },
      {} as any,
    );
    const submit = await handlers.handleFactSubmitBatch(
      { facts: [draft()], callerScope: scope },
      {} as any,
    );

    expect(dryRun).toEqual(rejection);
    expect(submit).toMatchObject({
      success: false,
      message: rejection.message,
      validationErrors: rejection.validationErrors,
    });
    expect(factService.submitBinaryFacts).not.toHaveBeenCalled();
  });

  it.each([
    ["a bare array", [draft()]],
    ["no facts", {}],
  ])("refuses %s", async (_, payload) => {
    await expect(
      handlers.handleFactValidateBatch(payload, {} as any),
    ).rejects.toThrow("Invalid batch data format");
    expect(factService.checkBatch).not.toHaveBeenCalled();
  });

  it("looks for duplicates in the collections the caller sends (#810)", async () => {
    await handlers.handleFactValidateBatch(
      { facts: [draft()], visibleCollections: ["500", "600"] },
      {} as any,
    );
    expect(factService.checkBatch.mock.calls[0].slice(1)).toEqual([
      null,
      ["500", "600"],
    ]);

    await handlers.handleFactValidateBatch({ facts: [draft()] }, {} as any);
    expect(factService.checkBatch.mock.calls[1].slice(1)).toEqual([
      null,
      undefined,
    ]);
  });

  // A collection is named by its UID as text; anything else names none, so
  // it is left out (a narrower view, never a wider one).
  it("leaves out of the view anything that isn't a UID (#30)", async () => {
    await handlers.handleFactValidateBatch(
      { facts: [draft()], visibleCollections: [500, "600", "", "0", null] },
      {} as any,
    );
    expect(factService.checkBatch.mock.calls[0][2]).toEqual(["600"]);
  });

  it("submit refuses duplicates in the caller's own view (#810)", async () => {
    await handlers.handleFactSubmitBatch(
      { facts: [draft()], callerScope: scope },
      {} as any,
    );
    expect(factService.checkBatch.mock.calls[0].slice(1)).toEqual([
      ["500"],
      ["500"],
    ]);
  });
});
