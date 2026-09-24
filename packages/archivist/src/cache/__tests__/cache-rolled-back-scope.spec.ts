import { CacheService } from '../cache.service';
import { runInScope } from '../../graph/transaction-scope';

/**
 * #1046: a method dry-run rolls back its Postgres writes, so CacheService
 * must not write Redis inside the rolled-back scope. Reads still work.
 */
describe('CacheService inside a rolled-back scope (#1046)', () => {
  const WRITES = ['sadd', 'srem', 'del', 'rpush', 'set', 'lpush', 'hset'];
  let redis: Record<string, jest.Mock>;
  let cache: CacheService;

  const inScope = <T>(fn: () => Promise<T>) =>
    runInScope({ query: jest.fn() } as any, fn).result;

  const writesMade = () =>
    WRITES.filter((command) => redis[command].mock.calls.length > 0);

  beforeEach(() => {
    redis = {
      smembers: jest.fn().mockResolvedValue(['11']),
      sismember: jest.fn().mockResolvedValue(0),
      lrange: jest.fn().mockResolvedValue(['5', '4', '730000']),
      get: jest.fn().mockResolvedValue('42'),
      scan: jest.fn().mockResolvedValue(['0', ['rlc:entity:5:lineage']]),
    };
    for (const command of WRITES)
      redis[command] = jest.fn().mockResolvedValue(1);

    const linearization = {
      calculateLineage: jest.fn().mockResolvedValue([5, 4, 730000]),
    };
    cache = new CacheService(redis as any, linearization as any);
  });

  it('skips every write a new 1146 fact would make', async () => {
    await inScope(() =>
      cache.appendFact({
        fact_uid: 900,
        lh_object_uid: 5,
        rel_type_uid: 1146,
        rh_object_uid: 4,
      } as any),
    );

    expect(writesMade()).toEqual([]);
  });

  it('skips the writes of entity and fact removal', async () => {
    await inScope(async () => {
      await cache.removeFromFactsInvolvingEntity(5, 900);
      await cache.removeEntity(5);
      await cache.clearEntityLineageCacheComplete();
      await cache.setMinFreeFactUID(7);
    });

    expect(writesMade()).toEqual([]);
  });

  it('still reads the real cache', async () => {
    const [lineage, descendants, facts] = await inScope(() =>
      Promise.all([
        cache.lineageOf(5),
        cache.allDescendantsOf(4),
        cache.allFactsInvolvingEntity(5),
      ]),
    );

    expect(lineage).toEqual([5, 4, 730000]);
    expect(descendants).toEqual([11]);
    expect(facts).toEqual([11]);
  });

  it('writes normally outside a scope', async () => {
    await cache.appendFact({
      fact_uid: 900,
      lh_object_uid: 5,
      rel_type_uid: 1146,
      rh_object_uid: 4,
    } as any);

    expect(writesMade()).toEqual(expect.arrayContaining(['sadd', 'rpush']));
  });
});
