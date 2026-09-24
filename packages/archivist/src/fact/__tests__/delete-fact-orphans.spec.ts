import { FactService } from '../fact.service';
import { deleteFactQuery, entityHasFactsQuery } from '../../graph/queries.pg';

/**
 * #1044: after deleting a fact, deleteFact asks Postgres, on the same
 * transaction, which endpoints have no facts left, and clears only their
 * caches, after COMMIT.
 */
describe('FactService.deleteFact orphan detection (#1044)', () => {
  let factService: FactService;
  let client: { query: jest.Mock; release: jest.Mock };
  let removeEntity: jest.Mock;
  let remaining: Record<number, boolean>;
  let log: string[];

  const fact = (lh: number, rh: number) => ({
    fact_uid: 9,
    lh_object_uid: lh,
    rel_type_uid: 5935,
    rh_object_uid: rh,
    collection_uid: 500,
  });

  const serviceFor = (row: any) => {
    factService = new FactService(
      { getClient: jest.fn().mockResolvedValue(client) } as any,
      { _getFactInternal: jest.fn().mockResolvedValue(row) } as any,
      { removeEntity } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
    );
  };

  beforeEach(() => {
    remaining = {};
    log = [];
    client = {
      query: jest.fn(async (sql: string, params: any[] = []) => {
        if (sql === entityHasFactsQuery) {
          log.push(`probe ${params[0]}`);
          return { rows: remaining[params[0]] ? [{ '?column?': 1 }] : [] };
        }
        log.push(sql === deleteFactQuery ? 'DELETE' : sql);
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    removeEntity = jest.fn(async (uid) => {
      log.push(`removeEntity ${uid}`);
    });
  });

  it('clears no cache when both endpoints still have facts', async () => {
    remaining = { 1: true, 2: true };
    serviceFor(fact(1, 2));

    await factService.deleteFact(9, null);

    expect(removeEntity).not.toHaveBeenCalled();
  });

  it('clears only the endpoint left without facts, after COMMIT', async () => {
    remaining = { 2: true };
    serviceFor(fact(1, 2));

    await factService.deleteFact(9, null);

    expect(log).toEqual([
      'BEGIN',
      'DELETE',
      'probe 1',
      'probe 2',
      'COMMIT',
      'removeEntity 1',
    ]);
  });

  it('clears both endpoints when neither has facts left', async () => {
    serviceFor(fact(1, 2));

    await factService.deleteFact(9, null);

    expect(removeEntity.mock.calls).toEqual([[1], [2]]);
  });

  it('probes a self-referential fact’s entity once', async () => {
    serviceFor(fact(1, 1));

    await factService.deleteFact(9, null);

    expect(log.filter((line) => line.startsWith('probe'))).toEqual(['probe 1']);
    expect(removeEntity.mock.calls).toEqual([[1]]);
  });

  it('clears no cache when the delete rolls back', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql === deleteFactQuery) throw new Error('boom');
      return { rows: [] };
    });
    serviceFor(fact(1, 2));

    await expect(factService.deleteFact(9, null)).rejects.toThrow('boom');

    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(removeEntity).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalled();
  });
});
