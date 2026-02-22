import { ApertureGateway } from './aperture.gateway';

describe('ApertureGateway', () => {
  describe('clearEnvironment', () => {
    it('broadcasts facts unloaded with the UUID environment id', async () => {
      const environmentService = {
        findOne: jest.fn(),
        clearFacts: jest.fn(),
      };
      const archivistClient = {
        on: jest.fn(),
      };

      const gateway = new ApertureGateway(
        environmentService as any,
        archivistClient as any,
      );
      const serverEmit = jest.fn();
      (gateway as any).server = { emit: serverEmit };

      const environmentId = '2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41';
      const userId = '42';
      environmentService.findOne.mockResolvedValue({
        id: environmentId,
        facts: [{ fact_uid: 10 }, { fact_uid: 11 }],
      });
      environmentService.clearFacts.mockResolvedValue(undefined);

      const response = await gateway.clearEnvironment(
        {} as any,
        {
          id: 'req-1',
          type: 'aperture.environment/clear',
          payload: { userId, environmentId },
        },
      );

      expect(environmentService.findOne).toHaveBeenCalledWith(
        environmentId,
        userId,
      );
      expect(environmentService.clearFacts).toHaveBeenCalledWith(
        environmentId,
        userId,
      );
      expect(serverEmit).toHaveBeenCalledWith(
        'aperture.facts/unloaded',
        expect.objectContaining({
          factUids: [10, 11],
          modelUids: [],
          userId: Number(userId),
          environmentId,
        }),
      );
      expect(response).toEqual(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ factUids: [10, 11] }),
        }),
      );
    });
  });
});
