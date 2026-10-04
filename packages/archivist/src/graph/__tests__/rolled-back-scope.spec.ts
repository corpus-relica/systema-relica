import { GraphServicePg } from "../graph.service.pg";
import { inRolledBackScope } from "../transaction-scope";

/**
 * #1046: GraphServicePg.runRolledBack puts every query issued inside it on
 * one transaction that is always rolled back. Services that manage their own
 * transactions nest through a savepoint proxy.
 */
const pool = {
  query: jest.fn(),
  connect: jest.fn(),
  end: jest.fn(),
};
jest.mock("pg", () => ({ Pool: jest.fn(() => pool) }));

describe("GraphServicePg rolled-back scope (#1046)", () => {
  let graph: GraphServicePg;
  let client: { query: jest.Mock; release: jest.Mock };
  let statements: string[];

  beforeEach(() => {
    statements = [];
    client = {
      query: jest.fn(async (text: string) => {
        statements.push(text.trim());
        if (text === "SELECT boom") throw new Error("boom");
        return { rows: [] };
      }),
      release: jest.fn(),
    };
    pool.query.mockReset().mockResolvedValue({ rows: [] });
    pool.connect.mockReset().mockResolvedValue(client);
    graph = new GraphServicePg(undefined as any);
  });

  it("uses the pool directly outside a scope", async () => {
    await graph.execQuery("SELECT 1");

    expect(pool.query).toHaveBeenCalledWith("SELECT 1", []);
    expect(pool.connect).not.toHaveBeenCalled();
    expect(inRolledBackScope()).toBe(false);
  });

  it("runs every query on one client, each under a savepoint, then rolls back", async () => {
    const value = await graph.runRolledBack(async () => {
      expect(inRolledBackScope()).toBe(true);
      await graph.execQuery("SELECT 1");
      await graph.execWriteQuery("DELETE FROM facts WHERE fact_uid = $1", [7]);
      return "done";
    });

    expect(value).toBe("done");
    expect(pool.query).not.toHaveBeenCalled();
    expect(statements).toEqual([
      "BEGIN",
      "SAVEPOINT rlc_sp_1",
      "SELECT 1",
      "RELEASE SAVEPOINT rlc_sp_1",
      "SAVEPOINT rlc_sp_2",
      "DELETE FROM facts WHERE fact_uid = $1",
      "RELEASE SAVEPOINT rlc_sp_2",
      "ROLLBACK",
    ]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("rolls back and rethrows when the body throws", async () => {
    await expect(
      graph.runRolledBack(async () => {
        await graph.execQuery("INSERT INTO facts VALUES (1)");
        throw new Error("assert failed");
      }),
    ).rejects.toThrow("assert failed");

    expect(statements[statements.length - 1]).toBe("ROLLBACK");
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("isolates a failed statement so later statements still run", async () => {
    await graph.runRolledBack(async () => {
      await expect(graph.execQuery("SELECT boom")).rejects.toThrow("boom");
      await graph.execQuery("SELECT 2");
    });

    expect(statements).toEqual([
      "BEGIN",
      "SAVEPOINT rlc_sp_1",
      "SELECT boom",
      "ROLLBACK TO SAVEPOINT rlc_sp_1",
      "RELEASE SAVEPOINT rlc_sp_1",
      "SAVEPOINT rlc_sp_2",
      "SELECT 2",
      "RELEASE SAVEPOINT rlc_sp_2",
      "ROLLBACK",
    ]);
  });

  it("maps a nested BEGIN/COMMIT/ROLLBACK onto savepoints on the same connection", async () => {
    await graph.runRolledBack(async () => {
      const inner = await graph.getClient();
      await inner.query("BEGIN");
      await inner.query("DELETE FROM facts WHERE fact_uid = $1", [1]);
      await inner.query("COMMIT");
      inner.release();

      const failing = await graph.getClient();
      await failing.query("BEGIN");
      await failing.query("ROLLBACK");
      failing.release();
    });

    expect(pool.connect).toHaveBeenCalledTimes(1);
    expect(statements).toEqual([
      "BEGIN",
      "SAVEPOINT rlc_sp_1",
      "SAVEPOINT rlc_sp_2",
      "DELETE FROM facts WHERE fact_uid = $1",
      "RELEASE SAVEPOINT rlc_sp_2",
      "RELEASE SAVEPOINT rlc_sp_1",
      "SAVEPOINT rlc_sp_3",
      "ROLLBACK TO SAVEPOINT rlc_sp_3",
      "RELEASE SAVEPOINT rlc_sp_3",
      "ROLLBACK",
    ]);
    // The proxy's release() must not hand the scope's connection back.
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("keeps concurrent statements from interleaving their savepoints", async () => {
    await graph.runRolledBack(async () => {
      await Promise.all([
        graph.execQuery("SELECT a"),
        graph.execQuery("SELECT b"),
      ]);
    });

    expect(statements).toEqual([
      "BEGIN",
      "SAVEPOINT rlc_sp_1",
      "SELECT a",
      "RELEASE SAVEPOINT rlc_sp_1",
      "SAVEPOINT rlc_sp_2",
      "SELECT b",
      "RELEASE SAVEPOINT rlc_sp_2",
      "ROLLBACK",
    ]);
  });

  it("joins an enclosing scope instead of opening a second transaction", async () => {
    await graph.runRolledBack(() =>
      graph.runRolledBack(() => graph.execQuery("SELECT 1")),
    );

    expect(pool.connect).toHaveBeenCalledTimes(1);
    expect(statements.filter((s) => s === "BEGIN")).toHaveLength(1);
  });

  it("fails a query issued by detached work after the scope ended", async () => {
    // A continuation scheduled inside the scope keeps the scope's context
    // even when it runs after the scope has ended.
    let open: () => void = () => undefined;
    let late: Promise<unknown> = Promise.resolve();
    await graph.runRolledBack(async () => {
      const gate = new Promise<void>((resolve) => (open = resolve));
      late = gate.then(() => graph.execQuery("SELECT late"));
      late.catch(() => undefined);
    });
    open();

    await expect(late).rejects.toThrow(
      "Query issued after its rolled-back scope ended",
    );
    expect(statements).not.toContain("SELECT late");
  });

  it("refuses transaction statements it cannot map", async () => {
    await graph.runRolledBack(async () => {
      const inner = await graph.getClient();
      await expect(
        inner.query("BEGIN ISOLATION LEVEL SERIALIZABLE"),
      ).rejects.toThrow("Unsupported transaction statement");
    });
  });
});
