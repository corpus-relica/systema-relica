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

  describe('relationInstanceLoad (#948)', () => {
    const fact = {
      fact_uid: 2000000001,
      lh_object_uid: 100,
      rel_type_uid: 1190,
      rh_object_uid: 200,
    };

    const makeGateway = (archivistClientOverrides = {}) => {
      const environmentService = {
        findOne: jest.fn(),
        findDefaultForUser: jest.fn(),
        addFacts: jest.fn(),
      };
      const archivistClient = {
        on: jest.fn(),
        getFact: jest.fn().mockResolvedValue(fact),
        ...archivistClientOverrides,
      };
      const gateway = new ApertureGateway(
        environmentService as any,
        archivistClient as any,
      );
      const serverEmit = jest.fn();
      (gateway as any).server = { emit: serverEmit };
      return { gateway, environmentService, archivistClient, serverEmit };
    };

    it('re-fetches the fact scoped, adds it to the environment, and broadcasts', async () => {
      const { gateway, environmentService, archivistClient, serverEmit } =
        makeGateway();
      const environmentId = '2f6fc924-6e6c-4b0c-bf83-c298b2e5cf41';
      environmentService.findOne.mockResolvedValue({ id: environmentId });
      environmentService.addFacts.mockResolvedValue({
        id: environmentId,
        facts: [fact],
      });

      const response = await gateway.relationInstanceLoad({} as any, {
        id: 'req-1',
        type: 'aperture.relation/instance-load',
        payload: {
          userId: 42,
          environmentId,
          factUid: fact.fact_uid,
          visibleCollections: [500001],
        },
      } as any);

      expect(archivistClient.getFact).toHaveBeenCalledWith(fact.fact_uid, [
        500001,
      ]);
      expect(environmentService.addFacts).toHaveBeenCalledWith(
        environmentId,
        '42',
        [fact],
      );
      expect(serverEmit).toHaveBeenCalledWith(
        'aperture.facts/loaded',
        expect.objectContaining({ facts: [fact], environmentId }),
      );
      expect(response).toEqual(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ facts: [fact] }),
        }),
      );
    });

    it('falls back to the default environment when environmentId is absent', async () => {
      const { gateway, environmentService } = makeGateway();
      environmentService.findDefaultForUser.mockResolvedValue({ id: 'env-1' });
      environmentService.addFacts.mockResolvedValue({ id: 'env-1' });

      await gateway.relationInstanceLoad({} as any, {
        id: 'req-2',
        type: 'aperture.relation/instance-load',
        payload: { userId: 42, factUid: fact.fact_uid, visibleCollections: [] },
      } as any);

      expect(environmentService.findDefaultForUser).toHaveBeenCalledWith('42');
      expect(environmentService.findOne).not.toHaveBeenCalled();
    });

    it('errors without touching the environment when the fact is not visible (truthy miss-envelope)', async () => {
      const { gateway, environmentService, serverEmit } = makeGateway({
        // #937: socket client resolves {success, data: null} on misses
        getFact: jest.fn().mockResolvedValue({ success: true, data: null }),
      });

      const response = await gateway.relationInstanceLoad({} as any, {
        id: 'req-3',
        type: 'aperture.relation/instance-load',
        payload: { userId: 42, factUid: 999, visibleCollections: [500001] },
      } as any);

      expect(response.success).toBe(false);
      expect(environmentService.addFacts).not.toHaveBeenCalled();
      expect(serverEmit).not.toHaveBeenCalled();
    });
  });
});
