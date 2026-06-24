import { EntityHandlers } from '../entity.handlers';

/**
 * Unit tests for EntityHandlers.handleEntityRename (#833).
 * The handler is a thin validate-and-delegate over EntityRetrievalService.
 */
describe('EntityHandlers.handleEntityRename (#833)', () => {
  let renameEntity: jest.Mock;
  let handlers: EntityHandlers;
  const client: any = {};

  beforeEach(() => {
    renameEntity = jest.fn();
    const entityRetrievalService: any = { renameEntity };
    handlers = new EntityHandlers(
      {} as any, // gellishBaseService
      entityRetrievalService,
      {} as any, // submissionService
    );
  });

  it('delegates to renameEntity with a trimmed name and returns the result', async () => {
    renameEntity.mockResolvedValue({
      success: true,
      entity_uid: 42,
      new_name: 'Widget',
      updatedRowCount: 7,
    });

    const res = await handlers.handleEntityRename(
      { entity_uid: 42, new_name: '  Widget  ' },
      client,
    );

    expect(renameEntity).toHaveBeenCalledWith(42, 'Widget');
    expect(res).toEqual({
      success: true,
      entity_uid: 42,
      new_name: 'Widget',
      updatedRowCount: 7,
    });
  });

  it.each([
    ['zero', 0],
    ['negative', -5],
    ['non-integer', 1.5],
    ['non-number', 'x' as any],
    ['missing', undefined as any],
  ])('rejects a %s entity_uid', async (_label, entity_uid) => {
    await expect(
      handlers.handleEntityRename({ entity_uid, new_name: 'X' } as any, client),
    ).rejects.toThrow(/entity_uid/);
    expect(renameEntity).not.toHaveBeenCalled();
  });

  it.each([
    ['empty', ''],
    ['whitespace', '   '],
    ['missing', undefined as any],
  ])('rejects a %s new_name', async (_label, new_name) => {
    await expect(
      handlers.handleEntityRename({ entity_uid: 42, new_name } as any, client),
    ).rejects.toThrow(/new_name/);
    expect(renameEntity).not.toHaveBeenCalled();
  });

  it('propagates a service failure as a thrown error', async () => {
    renameEntity.mockResolvedValue({ success: false, error: 'db down' });

    await expect(
      handlers.handleEntityRename({ entity_uid: 42, new_name: 'X' }, client),
    ).rejects.toThrow('db down');
  });
});
