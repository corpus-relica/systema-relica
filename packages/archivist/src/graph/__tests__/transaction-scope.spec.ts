import {
  CommitOutcomeUnknownError,
  COMMITTING_SCOPES_WARNING,
  GraphServicePg,
  ScopeTimeoutError,
} from "../graph.service.pg";
import {
  currentScope,
  deferToCommit,
  inRolledBackScope,
  inTransactionScope,
  mintedInScope,
  noteMinted,
} from "../transaction-scope";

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

describe("GraphServicePg transaction scopes (#1046, #1054)", () => {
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
      "Query issued after its transaction scope ended",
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

  it("drops work deferred to a commit", async () => {
    const work = jest.fn();
    await graph.runRolledBack(async () => {
      expect(deferToCommit(work)).toBe(true);
    });

    expect(work).not.toHaveBeenCalled();
  });

  describe("committing scope (#1054)", () => {
    it("runs every query on one client, each under a savepoint, then commits", async () => {
      const value = await graph.runCommitted(async () => {
        expect(inTransactionScope()).toBe(true);
        expect(inRolledBackScope()).toBe(false);
        await graph.execWriteQuery("INSERT INTO facts VALUES (1)");
        return "done";
      });

      expect(value).toBe("done");
      expect(statements).toEqual([
        "BEGIN",
        "SAVEPOINT rlc_sp_1",
        "INSERT INTO facts VALUES (1)",
        "RELEASE SAVEPOINT rlc_sp_1",
        "COMMIT",
      ]);
      expect(client.release).toHaveBeenCalledTimes(1);
      expect(client.release).toHaveBeenCalledWith(undefined);
    });

    it("rolls back, drops deferred work and rethrows the original error", async () => {
      const work = jest.fn();
      await expect(
        graph.runCommitted(async () => {
          await graph.execWriteQuery("INSERT INTO facts VALUES (1)");
          deferToCommit(work);
          throw new Error("nested method failed");
        }),
      ).rejects.toThrow("nested method failed");

      expect(statements[statements.length - 1]).toBe("ROLLBACK");
      expect(statements).not.toContain("COMMIT");
      expect(work).not.toHaveBeenCalled();
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it("runs deferred work after COMMIT and release, in order, outside the scope", async () => {
      const seen: string[] = [];
      const record = (name: string) => () => {
        seen.push(
          `${name}:${statements[statements.length - 1]}:${client.release.mock.calls.length}:${currentScope() === undefined}`,
        );
      };

      await graph.runCommitted(async () => {
        deferToCommit(record("second"));
        deferToCommit(record("third"));
        deferToCommit(record("first"), { first: true });
        await graph.execQuery("SELECT 1");
      });

      expect(seen).toEqual([
        "first:COMMIT:1:true",
        "second:COMMIT:1:true",
        "third:COMMIT:1:true",
      ]);
    });

    it("keeps going when one piece of deferred work fails", async () => {
      const later = jest.fn();
      await graph.runCommitted(async () => {
        deferToCommit(() => {
          throw new Error("redis down");
        });
        deferToCommit(later);
      });

      expect(later).toHaveBeenCalledTimes(1);
    });

    it("treats a failed COMMIT as a failure and drops deferred work", async () => {
      const work = jest.fn();
      client.query.mockImplementation(async (text: string) => {
        statements.push(text.trim());
        if (text === "COMMIT") {
          throw Object.assign(new Error("serialization failure"), {
            code: "40001",
          });
        }
        return { rows: [] };
      });

      await expect(
        graph.runCommitted(async () => {
          deferToCommit(work);
        }),
      ).rejects.toThrow("serialization failure");

      expect(work).not.toHaveBeenCalled();
      expect(client.release).toHaveBeenCalledWith(expect.any(Error));
    });

    it("says it can't tell when the COMMIT gets no answer (#1276)", async () => {
      const work = jest.fn();
      client.query.mockImplementation(async (text: string) => {
        statements.push(text.trim());
        if (text === "COMMIT") throw new Error("Connection terminated");
        return { rows: [] };
      });

      const failure = await graph
        .runCommitted(async () => {
          deferToCommit(work);
        })
        .catch((error) => error);

      expect(failure).toBeInstanceOf(CommitOutcomeUnknownError);
      expect(failure.message).toContain("may or may not have been written");
      expect(work).not.toHaveBeenCalled();
    });

    it("joins an enclosing committing scope", async () => {
      await graph.runCommitted(() =>
        graph.runCommitted(() => graph.execQuery("SELECT 1")),
      );

      expect(pool.connect).toHaveBeenCalledTimes(1);
      expect(statements.filter((s) => s === "COMMIT")).toHaveLength(1);
    });

    it("stays rolled back inside a dry run", async () => {
      const work = jest.fn();
      await graph.runRolledBack(() =>
        graph.runCommitted(async () => {
          await graph.execQuery("SELECT 1");
          deferToCommit(work);
        }),
      );

      expect(statements).not.toContain("COMMIT");
      expect(statements[statements.length - 1]).toBe("ROLLBACK");
      expect(work).not.toHaveBeenCalled();
    });

    it("refuses a dry run inside a committing run", async () => {
      await expect(
        graph.runCommitted(() => graph.runRolledBack(async () => "dry")),
      ).rejects.toThrow("A dry run can't run inside a committing run");
      expect(statements[statements.length - 1]).toBe("ROLLBACK");
    });

    it("warns when many committing runs hold connections at once", async () => {
      const warn = jest
        .spyOn((graph as any).logger, "warn")
        .mockImplementation(() => undefined);
      let open: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (open = resolve));

      const runs = Array.from({ length: COMMITTING_SCOPES_WARNING }, () =>
        graph.runCommitted(() => gate),
      );
      await new Promise((resolve) => setImmediate(resolve));
      open();
      await Promise.all(runs);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain(
        `${COMMITTING_SCOPES_WARNING} committing runs`,
      );

      await graph.runCommitted(async () => undefined);
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it("rolls back a run that outlasts its time limit", async () => {
      const work = jest.fn();
      let finish: () => void = () => undefined;
      let later: Promise<unknown> = Promise.resolve();

      await expect(
        graph.runCommitted(
          async () => {
            await graph.execWriteQuery("INSERT INTO facts VALUES (1)");
            deferToCommit(work);
            await new Promise<void>((resolve) => (finish = resolve));
            later = graph.execWriteQuery("INSERT INTO facts VALUES (2)");
            later.catch(() => undefined);
          },
          { timeoutMs: 20 },
        ),
      ).rejects.toThrow(ScopeTimeoutError);

      expect(statements).toContain("SET LOCAL statement_timeout = 20");
      expect(statements[statements.length - 1]).toBe("ROLLBACK");
      expect(work).not.toHaveBeenCalled();

      // The abandoned run's next write fails instead of landing anywhere
      finish();
      await new Promise((resolve) => setImmediate(resolve));
      await expect(later).rejects.toThrow(
        "Query issued after its transaction scope ended",
      );
      expect(statements).not.toContain("INSERT INTO facts VALUES (2)");
    });

    describe("verify (#1266)", () => {
      it("checks the result inside the scope, then commits", async () => {
        const seen: unknown[] = [];
        const value = await graph.runCommitted(
          async () => {
            await graph.execWriteQuery("INSERT INTO facts VALUES (1)");
            return "made";
          },
          {
            verify: async (result) => {
              seen.push(result, inTransactionScope());
              await graph.execQuery("SELECT check");
            },
          },
        );

        expect(value).toBe("made");
        expect(seen).toEqual(["made", true]);
        expect(statements.indexOf("SELECT check")).toBeLessThan(
          statements.indexOf("COMMIT"),
        );
        expect(statements[statements.length - 1]).toBe("COMMIT");
      });

      it("rolls back, drops deferred work and rethrows when the check throws", async () => {
        const work = jest.fn();
        await expect(
          graph.runCommitted(
            async () => {
              await graph.execWriteQuery("INSERT INTO facts VALUES (1)");
              deferToCommit(work);
            },
            {
              verify: async () => {
                throw new Error("refused");
              },
            },
          ),
        ).rejects.toThrow("refused");

        expect(statements).not.toContain("COMMIT");
        expect(statements[statements.length - 1]).toBe("ROLLBACK");
        expect(work).not.toHaveBeenCalled();
      });

      it("is left to the scope's owner: a joining call doesn't verify", async () => {
        const verify = jest.fn(async () => {
          throw new Error("refused");
        });
        await graph.runRolledBack(() =>
          graph.runCommitted(async () => "inner", { verify }),
        );
        await graph.runCommitted(() =>
          graph.runCommitted(async () => "inner", { verify }),
        );

        expect(verify).not.toHaveBeenCalled();
      });

      it("counts the check against the time limit", async () => {
        await expect(
          graph.runCommitted(async () => "made", {
            timeoutMs: 20,
            verify: () => new Promise<void>(() => undefined),
          }),
        ).rejects.toThrow(ScopeTimeoutError);
        expect(statements[statements.length - 1]).toBe("ROLLBACK");
      });
    });
  });

  it("records the entity UIDs minted inside a scope, and only there (#1276)", async () => {
    noteMinted(["1"]);
    expect(mintedInScope()).toEqual([]);

    const seen = await graph.runRolledBack(async () => {
      noteMinted(["7", "8"]);
      noteMinted(["9"]);
      return [...mintedInScope()];
    });

    expect(seen).toEqual(["7", "8", "9"]);
    expect(mintedInScope()).toEqual([]);
  });
});
