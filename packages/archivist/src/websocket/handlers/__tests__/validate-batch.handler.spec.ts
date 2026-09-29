import { FactHandlers } from '../fact.handlers';

/**
 * #1105: fact:validateBatch is a dry run of fact:submitBatch's check. Both
 * fill in missing names and validate the same way; the dry run works on
 * copies, needs no caller scope and never writes.
 */
describe('FactHandlers.handleFactValidateBatch (#1105)', () => {
  const scope = {
    visibleCollections: [500],
    writableCollections: [500],
    isAdmin: false,
  };
  const names: Record<number, string> = {
    730044: 'physical object',
    1146: 'is a specialization of',
  };

  let factService: { validateFacts: jest.Mock; submitBinaryFacts: jest.Mock };
  let handlers: FactHandlers;

  // A new kind (temporary UID 1) with its supertype; rh name left blank.
  const draft = () => ({
    lh_object_uid: 1,
    lh_object_name: 'teapot',
    rel_type_uid: 1146,
    rh_object_uid: 730044,
    collection_uid: 500,
  });

  beforeEach(() => {
    factService = {
      validateFacts: jest.fn().mockResolvedValue({ valid: true }),
      submitBinaryFacts: jest.fn().mockResolvedValue({ facts: [] }),
    };
    handlers = new FactHandlers(
      factService as any,
      {
        getNames: jest.fn(async (uid: number) =>
          names[uid] ? [names[uid]] : [],
        ),
      } as any,
    );
  });

  it('validates without writing, and needs no caller scope', async () => {
    await expect(
      handlers.handleFactValidateBatch({ facts: [draft()] }, {} as any),
    ).resolves.toEqual({ valid: true, validationErrors: [] });
    expect(factService.validateFacts).toHaveBeenCalledTimes(1);
    expect(factService.submitBinaryFacts).not.toHaveBeenCalled();
  });

  it('fills in names exactly as submit does, on copies', async () => {
    const dryRun = [draft()];
    await handlers.handleFactValidateBatch({ facts: dryRun }, {} as any);
    await handlers.handleFactSubmitBatch(
      { facts: [draft()], callerScope: scope },
      {} as any,
    );

    const [validated] = factService.validateFacts.mock.calls[0];
    const [submitted] = factService.validateFacts.mock.calls[1];
    expect(validated).toEqual(submitted);
    expect(validated[0]).toMatchObject({
      rel_type_name: 'is a specialization of',
      rh_object_name: 'physical object',
    });
    // The caller's facts are untouched.
    expect(dryRun[0]).not.toHaveProperty('rh_object_name');
  });

  it('reports a rejection as data, in submit’s words', async () => {
    const errors = [{ index: 0, field: 'rh', message: 'name mismatch' }];
    factService.validateFacts.mockResolvedValue({
      valid: false,
      message: '1 of 1 facts failed validation',
      errors,
    });

    const dryRun = await handlers.handleFactValidateBatch(
      { facts: [draft()] },
      {} as any,
    );
    const submit = await handlers.handleFactSubmitBatch(
      { facts: [draft()], callerScope: scope },
      {} as any,
    );

    expect(dryRun).toEqual({
      valid: false,
      message: 'Batch validation failed: 1 of 1 facts failed validation',
      validationErrors: errors,
    });
    expect(submit).toMatchObject({
      success: false,
      message: dryRun.message,
      validationErrors: dryRun.validationErrors,
    });
  });

  it('carries the validator’s own failure with an empty error list', async () => {
    factService.validateFacts.mockResolvedValue({
      valid: false,
      message: 'Validation error: boom',
    });
    await expect(
      handlers.handleFactValidateBatch({ facts: [draft()] }, {} as any),
    ).resolves.toEqual({
      valid: false,
      message: 'Batch validation failed: Validation error: boom',
      validationErrors: [],
    });
  });

  it.each([
    ['a bare array', [draft()]],
    ['no facts', {}],
  ])('refuses %s', async (_, payload) => {
    await expect(
      handlers.handleFactValidateBatch(payload, {} as any),
    ).rejects.toThrow('Invalid batch data format');
    expect(factService.validateFacts).not.toHaveBeenCalled();
  });
});
