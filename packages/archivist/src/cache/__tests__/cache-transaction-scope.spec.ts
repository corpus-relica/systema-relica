import { CacheService } from "../cache.service";
import { runInScope } from "../../graph/transaction-scope";

/**
 * #1046: a method dry-run rolls back its Postgres writes, so it must not
 * write Redis either. Since #1047 reconcile is CacheService's only Redis
 * writer, and inside a rolled-back scope it writes to the scope's overlay.
 */
describe("CacheService inside a rolled-back scope (#1046, #1047)", () => {
  const WRITES = ["multi", "sadd", "srem", "del", "rpush", "set", "lpush"];
  let redis: Record<string, jest.Mock>;
  let cache: CacheService;

  const inScope = <T>(fn: () => Promise<T>) =>
    runInScope({ query: jest.fn() } as any, fn).result;

  const writesMade = () =>
    WRITES.filter((command) => redis[command].mock.calls.length > 0);

  beforeEach(() => {
    redis = {
      smembers: jest.fn().mockResolvedValue(["11"]),
      sismember: jest.fn().mockResolvedValue(0),
      lrange: jest.fn().mockResolvedValue(["5", "4", "730000"]),
    };
    for (const command of WRITES) redis[command] = jest.fn();
    const tx: any = {};
    for (const command of ["del", "rpush", "sadd", "srem"]) {
      tx[command] = jest.fn(() => tx);
    }
    tx.exec = jest.fn().mockResolvedValue([]);
    redis.multi.mockReturnValue(tx);

    const linearization = {
      lineageWithOrder: jest
        .fn()
        .mockResolvedValue({ lineage: ["5", "3", "730000"], order: "c3" }),
    };
    cache = new CacheService(redis as any, linearization as any);
  });

  it("writes nothing to Redis when reconciling inside a scope", async () => {
    await inScope(() => cache.reconcile(["5", "4"]));

    expect(writesMade()).toEqual([]);
  });

  it("still reads the real cache", async () => {
    const [lineage, descendants] = await inScope(() =>
      Promise.all([cache.lineageOf("9"), cache.allDescendantsOf("4")]),
    );

    expect(lineage).toEqual(["5", "4", "730000"]);
    expect(descendants).toEqual(["11"]);
  });

  it("writes normally outside a scope", async () => {
    await cache.reconcile(["5"]);

    expect(writesMade()).toEqual(["multi"]);
  });

  describe("inside a committing scope (#1054)", () => {
    const committing = <T>(fn: () => Promise<T>) =>
      runInScope({ query: jest.fn() } as any, fn, "commit");

    it("writes nothing before the COMMIT, but later work reads its changes", async () => {
      const { result } = committing(async () => {
        await cache.reconcile(["5"]);
        return cache.lineageOf("5");
      });

      expect(await result).toEqual(["5", "3", "730000"]);
      expect(writesMade()).toEqual([]);
    });

    it("reconciles everything it touched once, after the COMMIT, ahead of other work", async () => {
      const spy = jest.spyOn(cache, "reconcile");
      const { scope, result } = committing(async () => {
        await cache.reconcile(["5", "4"]);
        await cache.reconcile(["4", "9"]);
      });
      await result;
      expect(scope.afterCommit).toHaveLength(1);
      expect(writesMade()).toEqual([]);

      // GraphServicePg runs this after COMMIT, outside the scope
      await scope.afterCommit[0]();

      expect(spy).toHaveBeenLastCalledWith(["5", "4", "9"]);
      expect(writesMade()).toEqual(["multi"]);
    });

    it("leaves nothing to do when the scope rolls back", async () => {
      const { scope, result } = runInScope({ query: jest.fn() } as any, () =>
        cache.reconcile(["5"]),
      );
      await result;

      expect(scope.afterCommit).toHaveLength(0);
      expect(writesMade()).toEqual([]);
    });
  });
});
