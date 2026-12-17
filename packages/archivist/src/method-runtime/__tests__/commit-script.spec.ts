import {
  CREATE_DENIED_MESSAGE,
  SCRIPT_COMMIT_UNCERTAIN_MESSAGE,
  type MethodScriptStep,
} from "@relica/websocket-contracts";
import {
  MethodRuntimeService,
  SCRIPT_COMMIT_BUSY_MESSAGE,
  SCRIPT_COMMIT_TIME_LIMIT_MS,
} from "../method-runtime.service";
import {
  CommitOutcomeUnknownError,
  ScopeTimeoutError,
} from "../../graph/graph.service.pg";
import { Uid } from "@relica/types";

/**
 * #1276: commitScript runs the same steps as the dry run in ONE committing
 * scope, and rolls it back (by throwing inside it) unless every step ran,
 * the key matches the dry run's and Submit's check passes.
 */
describe("MethodRuntimeService.commitScript (#1276)", () => {
  let service: MethodRuntimeService;
  let events: string[];
  let graphService: {
    runRolledBack: jest.Mock;
    runCommitted: jest.Mock;
    execQuery: jest.Mock;
  };
  let invoke: jest.SpyInstance;
  let factService: { checkBatch: jest.Mock };

  const steps: MethodScriptStep[] = [
    { let: "neo", target: "990013", method: "create", args: { name: "Neo" } },
    { target: "$neo", method: "addAlias", args: { name: "Mr. Anderson" } },
  ];

  /** Both steps succeed: the first makes fact 30, the second 31 and deletes 10. */
  const stepsSucceed = (name = "Mr. Anderson") =>
    invoke.mockImplementation(async (_target, method) =>
      method === "create"
        ? { raw: { createdFacts: ["30"], returnMap: { newEntity: "1001" } } }
        : {
            raw: { createdFacts: ["31"], deletedFacts: ["10"], name },
            returnMap: { hydrated: true },
          },
    );

  const scope = (label: string) =>
    jest.fn(async (fn: () => Promise<unknown>) => {
      events.push(`begin ${label}`);
      try {
        const value = await fn();
        events.push(`end ${label}`);
        return value;
      } catch (error) {
        events.push(`rollback ${label}`);
        throw error;
      }
    });

  beforeEach(() => {
    events = [];
    graphService = {
      runRolledBack: scope("dry run"),
      runCommitted: scope("commit"),
      execQuery: jest.fn(async (_sql: string, [uids]: Uid[][]) =>
        uids.map((uid) => ({ fact_uid: uid, rel_type_uid: "1225" })),
      ),
    };
    factService = {
      checkBatch: jest.fn(async () => ({ valid: true, validationErrors: [] })),
    };
    service = new MethodRuntimeService(
      {} as any,
      {} as any,
      factService as any,
      {} as any,
      {} as any,
      {} as any,
      graphService as any,
      {} as any,
      {} as any,
    );
    invoke = jest.spyOn(service, "invoke");
  });

  /** The key a dry run answers, into collection `collectionUid`. */
  const dryRunKey = async (collectionUid?: Uid) => {
    stepsSucceed();
    const dryRun = await service.dryRunScript(
      steps,
      ["500"],
      "500",
      collectionUid,
    );
    events = [];
    graphService.runRolledBack.mockClear();
    invoke.mockClear();
    return dryRun.key!;
  };

  it("commits the reviewed script in one transaction, with its time limit", async () => {
    const key = await dryRunKey("77");

    const result = await service.commitScript(
      steps,
      key,
      ["500"],
      "500",
      "77",
      true,
      ["77"],
    );

    expect(result).toEqual({
      outcome: "committed",
      steps: [
        {
          index: 0,
          let: "neo",
          target: "990013",
          method: "create",
          created: [{ fact_uid: "30", rel_type_uid: "1225" }],
          deleted: [],
          values: { newEntity: "1001" },
        },
        {
          index: 1,
          target: "1001",
          method: "addAlias",
          created: [{ fact_uid: "31", rel_type_uid: "1225" }],
          deleted: ["10"],
          returnMap: { hydrated: true },
        },
      ],
      created: [
        { fact_uid: "30", rel_type_uid: "1225" },
        { fact_uid: "31", rel_type_uid: "1225" },
      ],
      deleted: ["10"],
      validation: { valid: true, validationErrors: [], checked: 2 },
    });
    expect(graphService.runCommitted).toHaveBeenCalledTimes(1);
    expect(graphService.runCommitted.mock.calls[0][1]).toEqual({
      timeoutMs: SCRIPT_COMMIT_TIME_LIMIT_MS,
    });
    expect(graphService.runRolledBack).not.toHaveBeenCalled();
    expect(events).toEqual(["begin commit", "end commit"]);
    // Every step runs as the caller, in the committing scope
    expect(invoke.mock.calls[0]).toEqual([
      "990013",
      "create",
      { name: "Neo" },
      ["500"],
      "500",
      "77",
      true,
      ["77"],
      { libraryEdit: false },
    ]);
  });

  it("writes nothing when a step fails", async () => {
    const key = await dryRunKey();
    invoke.mockReset();
    invoke
      .mockResolvedValueOnce({
        raw: { createdFacts: ["30"], returnMap: { newEntity: "1001" } },
      })
      .mockRejectedValueOnce(new Error("No such method"));

    const result = await service.commitScript(steps, key, ["500"], "500");

    expect(result).toMatchObject({
      outcome: "refused",
      reason: "failed-step",
      failedStep: { index: 1, method: "addAlias", message: "No such method" },
    });
    expect(result.outcome === "refused" && result.message).toContain(
      "Nothing was written",
    );
    expect(events).toEqual(["begin commit", "rollback commit"]);
  });

  it("writes nothing when what it would write changed since the dry run", async () => {
    const key = await dryRunKey();
    // The second step now makes a different fact than the reviewed run did
    invoke.mockImplementation(async (_target, method) =>
      method === "create"
        ? { raw: { createdFacts: ["30"], returnMap: { newEntity: "1001" } } }
        : { raw: { createdFacts: ["32"] } },
    );
    graphService.execQuery.mockImplementation(
      async (_sql: string, [uids]: Uid[][]) =>
        uids.map((uid) => ({
          fact_uid: uid,
          rel_type_uid: uid === "32" ? "1981" : "1225",
        })),
    );

    const result = await service.commitScript(steps, key, ["500"], "500");

    expect(result).toMatchObject({ outcome: "refused", reason: "changed" });
    expect(events).toEqual(["begin commit", "rollback commit"]);
  });

  it("writes nothing into another collection than the dry run's", async () => {
    const key = await dryRunKey("77");

    const result = await service.commitScript(steps, key, ["500"], "500", "78");

    expect(result).toMatchObject({ outcome: "refused", reason: "changed" });
  });

  it("writes nothing for a script other than the one dry-run", async () => {
    const key = await dryRunKey();
    const edited = [steps[0], { ...steps[1], args: { name: "Thomas" } }];

    const result = await service.commitScript(edited, key, ["500"], "500");

    expect(result).toMatchObject({ outcome: "refused", reason: "changed" });
  });

  it("writes nothing when Submit's check refuses what it would write", async () => {
    const key = await dryRunKey();
    const refusal = {
      valid: false,
      message: "1 fact failed",
      validationErrors: [{ index: 1, field: "rh_object_uid", message: "no" }],
    };
    factService.checkBatch.mockResolvedValue(refusal);

    const result = await service.commitScript(steps, key, ["500"], "500");

    expect(result).toMatchObject({
      outcome: "refused",
      reason: "invalid",
      validation: {
        valid: false,
        validationErrors: [{ index: 1, fact_uid: "31" }],
      },
    });
    expect(result.outcome === "refused" && result.message).toContain(
      "1 fact failed",
    );
    expect(events).toEqual(["begin commit", "rollback commit"]);
  });

  it("answers a run past its time limit as refused", async () => {
    graphService.runCommitted.mockRejectedValue(
      new ScopeTimeoutError(SCRIPT_COMMIT_TIME_LIMIT_MS),
    );

    const result = await service.commitScript(steps, "k", ["500"], "500");

    expect(result).toEqual({
      outcome: "refused",
      reason: "timeout",
      message: "Took longer than 105 s; rolled back, nothing was written",
    });
  });

  it("answers a COMMIT that got no answer as uncertain", async () => {
    graphService.runCommitted.mockRejectedValue(
      new CommitOutcomeUnknownError(new Error("Connection terminated")),
    );

    const result = await service.commitScript(steps, "k", ["500"], "500");

    expect(result).toEqual({
      outcome: "uncertain",
      message: SCRIPT_COMMIT_UNCERTAIN_MESSAGE,
    });
  });

  it("throws a denial of the caller's access, rolled back", async () => {
    invoke.mockRejectedValue(new Error(CREATE_DENIED_MESSAGE));

    await expect(
      service.commitScript(steps, "k", ["500"], "500"),
    ).rejects.toThrow(CREATE_DENIED_MESSAGE);
    expect(events).toEqual(["begin commit", "rollback commit"]);
  });

  it("refuses a malformed script before opening a transaction", async () => {
    await expect(
      service.commitScript([] as MethodScriptStep[], "k", ["500"], "500"),
    ).rejects.toThrow("Invalid method script");
    expect(graphService.runCommitted).not.toHaveBeenCalled();
  });

  it("runs one script commit at a time, refusing another meanwhile", async () => {
    const key = await dryRunKey();
    let finish!: () => void;
    const held = new Promise<void>((resolve) => (finish = resolve));
    graphService.runCommitted.mockImplementationOnce(async (fn) => {
      await held;
      return fn();
    });

    const first = service.commitScript(steps, key, ["500"], "500");
    const second = await service.commitScript(steps, key, ["500"], "500");
    expect(second).toEqual({
      outcome: "refused",
      reason: "busy",
      message: SCRIPT_COMMIT_BUSY_MESSAGE,
    });

    finish();
    expect((await first).outcome).toBe("committed");
    // Free again once it ended, failed or not
    graphService.runCommitted.mockRejectedValueOnce(new Error("boom"));
    await expect(
      service.commitScript(steps, key, ["500"], "500"),
    ).rejects.toThrow("boom");
    expect(
      (await service.commitScript(steps, key, ["500"], "500")).outcome,
    ).toBe("committed");
  });
});
