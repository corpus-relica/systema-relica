import { FactService } from '../fact.service';
import { deleteFactQuery } from '../../graph/queries.pg';

/**
 * #1047: deleting a 1146/1726 fact changes the taxonomy, so deleteFact
 * reconciles the fact's lh after COMMIT. Other deletes touch no cache.
 */
describe('FactService.deleteFact taxonomy reconcile (#1047)', () => {
  let log: string[];
  let client: { query: jest.Mock; release: jest.Mock };
  let reconcile: jest.Mock;

  const serviceFor = (row: any) =>
    new FactService(
      { getClient: jest.fn().mockResolvedValue(client) } as any,
      { _getFactInternal: jest.fn().mockResolvedValue(row) } as any,
      { reconcile } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );

  const fact = (rel_type_uid: any) => ({
    fact_uid: 9,
    lh_object_uid: '101',
    rel_type_uid,
    rh_object_uid: 202,
    collection_uid: 500,
  });

  beforeEach(() => {
    log = [];
    client = {
      query: jest.fn(async (sql: string) => {
        log.push(sql === deleteFactQuery ? 'DELETE' : sql);
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    reconcile = jest.fn(async (uids) => {
      log.push(`reconcile ${uids}`);
    });
  });

  it.each([1146, '1726'])(
    'reconciles the lh of a deleted %p fact after COMMIT',
    async (rel) => {
      await serviceFor(fact(rel)).deleteFact(9, null);

      expect(log).toEqual(['BEGIN', 'DELETE', 'COMMIT', 'reconcile 101']);
    },
  );

  it('reconciles nothing for a fact outside the taxonomy', async () => {
    await serviceFor(fact(1225)).deleteFact(9, null);

    expect(log).toEqual(['BEGIN', 'DELETE', 'COMMIT', 'reconcile ']);
  });

  it('reconciles nothing when the delete rolls back', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql === deleteFactQuery) throw new Error('boom');
      return { rows: [] };
    });

    await expect(serviceFor(fact(1146)).deleteFact(9, null)).rejects.toThrow(
      'boom',
    );
    expect(reconcile).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalled();
  });
});
