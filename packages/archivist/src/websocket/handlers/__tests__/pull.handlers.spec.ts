import { PullHandlers } from '../pull.handlers';

describe('PullHandlers', () => {
  const mockPullService = {
    pull: jest.fn(),
  } as any;

  const mockPushService = {
    scaffold: jest.fn(),
    prepareDraftsForPersist: jest.fn(),
    persist: jest.fn(),
  } as any;

  const handlers = new PullHandlers(mockPullService, mockPushService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('invokes pull service with provided payload', async () => {
    const payload = { rootUid: 42, spec: { name: '_self' } };
    const expectedResult = { _uid: 42 };
    mockPullService.pull.mockResolvedValue(expectedResult);

    const result = await handlers.handlePullFetch(payload, {} as any);

    expect(mockPullService.pull).toHaveBeenCalledWith(42, payload.spec);
    expect(result).toEqual({ result: expectedResult });
  });

  it('throws when rootUid is missing', async () => {
    await expect(
      handlers.handlePullFetch(
        { rootUid: undefined as any, spec: {} },
        {} as any,
      ),
    ).rejects.toThrow('Valid numeric rootUid is required');
  });

  it('throws when spec is missing', async () => {
    await expect(
      handlers.handlePullFetch(
        { rootUid: 1, spec: undefined as any },
        {} as any,
      ),
    ).rejects.toThrow('Spec object is required');
  });
});
