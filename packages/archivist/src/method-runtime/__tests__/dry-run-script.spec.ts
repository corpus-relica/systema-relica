import {
  MAX_SCRIPT_STEPS,
  CREATE_DENIED_MESSAGE,
  type MethodScriptStep,
} from "@relica/websocket-contracts";
import {
  MethodRuntimeService,
  SCRIPT_TIME_BUDGET_MS,
} from "../method-runtime.service";
import { Uid } from "@relica/types";

/**
 * #1264: dryRunScript runs every step through invoke inside ONE rolled-back
 * scope, fills in $name / $name.key from earlier steps' raw results, and
 * answers per step and in total.
 */
describe("MethodRuntimeService.dryRunScript (#1264)", () => {
  let service: MethodRuntimeService;
  let events: string[];
  let phase: "outside" | "in-scope" | "rolled-back";
  let graphService: { runRolledBack: jest.Mock; execQuery: jest.Mock };
  let invoke: jest.SpyInstance;
  let factService: { checkBatch: jest.Mock };

  // Facts that existed before the run, and facts the run makes.
  const before = new Set(["10", "11"]);
  let made: Set<Uid>;
  let gone: Set<Uid>;

  const rowFor = (uid: Uid) => ({ fact_uid: uid, rel_type_uid: "1225" });

  beforeEach(() => {
    events = [];
    phase = "outside";
    made = new Set();
    gone = new Set();
    graphService = {
      runRolledBack: jest.fn(async (fn) => {
        phase = "in-scope";
        events.push("begin");
        try {
          return await fn();
        } finally {
          phase = "rolled-back";
          events.push("rollback");
        }
      }),
      execQuery: jest.fn(async (_sql: string, [uids]: Uid[][]) => {
        events.push(`read ${uids.join(",")} ${phase}`);
        // Inside the scope the run's writes and deletes are visible; after
        // the rollback only what existed before.
        return uids
          .filter((uid) =>
            phase === "in-scope"
              ? (before.has(uid) || made.has(uid)) && !gone.has(uid)
              : before.has(uid),
          )
          .map(rowFor);
      }),
    };
    factService = {
      checkBatch: jest.fn(async (facts: any[]) => {
        events.push(`check ${facts.map((f) => f.fact_uid)} ${phase}`);
        return { valid: true, validationErrors: [] };
      }),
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

  /** A step's result as invoke gives it: hydrated returnMap, raw UIDs. */
  const resolvedWith = (raw: {
    createdFacts?: Uid[];
    deletedFacts?: Uid[];
    returnMap?: Record<string, Uid | Uid[]>;
    entityUid?: Uid;
  }) => {
    (raw.createdFacts ?? []).forEach((uid) => made.add(uid));
    (raw.deletedFacts ?? []).forEach((uid) => gone.add(uid));
    return {
      type: raw.returnMap ? "resolved" : "passthrough",
      ...(raw.returnMap ? { returnMap: { hydrated: true } } : {}),
      raw,
    } as any;
  };

  const script: MethodScriptStep[] = [
    {
      let: "trinity",
      target: "990013",
      method: "create",
      args: { name: "Trinity", kindUid: "990013" },
    },
    {
      let: "call",
      target: "193696",
      method: "addPart",
      args: { name: "the call" },
    },
    {
      target: "$call.part",
      method: "addParticipant",
      args: { participantUid: "$trinity", note: "$$5" },
    },
  ];

  it("runs every step in one scope, filling in earlier steps' results", async () => {
    invoke
      .mockImplementationOnce(async () => {
        events.push(`invoke create ${phase}`);
        return resolvedWith({
          createdFacts: ["30"],
          returnMap: { newEntity: "1001" },
        });
      })
      .mockImplementationOnce(async () => {
        events.push(`invoke addPart ${phase}`);
        return resolvedWith({
          createdFacts: ["31", "32"],
          returnMap: { part: "1002", compositionFact: "32" },
        });
      })
      .mockImplementationOnce(async () => {
        events.push(`invoke addParticipant ${phase}`);
        return resolvedWith({ createdFacts: ["33"], deletedFacts: ["10"] });
      });

    const result = await service.dryRunScript(
      script,
      ["500"],
      "500",
      "77",
      true,
    );

    expect(invoke.mock.calls).toEqual([
      [
        "990013",
        "create",
        { name: "Trinity", kindUid: "990013" },
        ["500"],
        "500",
        "77",
        true,
        [],
        { libraryEdit: false },
      ],
      [
        "193696",
        "addPart",
        { name: "the call" },
        ["500"],
        "500",
        "77",
        true,
        [],
        { libraryEdit: false },
      ],
      [
        "1002",
        "addParticipant",
        { participantUid: "1001", note: "$5" },
        ["500"],
        "500",
        "77",
        true,
        [],
        { libraryEdit: false },
      ],
    ]);
    expect(events).toEqual([
      "begin",
      "invoke create in-scope",
      "read 30 in-scope",
      "invoke addPart in-scope",
      "read 31,32 in-scope",
      "invoke addParticipant in-scope",
      "read 33 in-scope",
      "read 30,31,32,33 in-scope",
      "check 30,31,32,33 in-scope",
      "rollback",
      "read 10 rolled-back",
    ]);
    expect(result.ok).toBe(true);
    expect(result.failedStep).toBeUndefined();
    expect(result.steps).toEqual([
      {
        index: 0,
        let: "trinity",
        target: "990013",
        method: "create",
        wouldCreate: [rowFor("30")],
        wouldDelete: [],
        values: { newEntity: "1001" },
        returnMap: { hydrated: true },
      },
      {
        index: 1,
        let: "call",
        target: "193696",
        method: "addPart",
        wouldCreate: [rowFor("31"), rowFor("32")],
        wouldDelete: [],
        values: { part: "1002", compositionFact: "32" },
        returnMap: { hydrated: true },
      },
      {
        index: 2,
        target: "1002",
        method: "addParticipant",
        wouldCreate: [rowFor("33")],
        wouldDelete: [rowFor("10")],
      },
    ]);
    expect(result.wouldCreate).toEqual(["30", "31", "32", "33"].map(rowFor));
    expect(result.wouldDelete).toEqual([rowFor("10")]);
    expect(result.validation).toEqual({
      valid: true,
      validationErrors: [],
      checked: 4,
    });
  });

  it("shows a fact made then deleted under both steps, and in neither total", async () => {
    invoke
      .mockResolvedValueOnce(
        resolvedWith({
          createdFacts: ["30"],
          returnMap: { newEntity: "1001" },
        }),
      )
      .mockImplementationOnce(async () =>
        resolvedWith({ deletedFacts: ["30"] }),
      );

    const result = await service.dryRunScript(
      [
        { let: "a", target: "1", method: "create" },
        { target: "$a", method: "removeIt" },
      ],
      ["500"],
      "500",
    );

    expect(result.steps[0].wouldCreate).toEqual([rowFor("30")]);
    expect(result.steps[1].wouldDelete).toEqual([rowFor("30")]);
    expect(result.wouldCreate).toEqual([]);
    expect(result.wouldDelete).toEqual([]);
    // Only what the run would leave behind is checked (#1265).
    expect(factService.checkBatch).not.toHaveBeenCalled();
    expect(result.validation).toMatchObject({ valid: true, checked: 0 });
  });

  it("stops at a failing step and keeps the steps before it", async () => {
    invoke
      .mockResolvedValueOnce(
        resolvedWith({
          createdFacts: ["30"],
          returnMap: { newEntity: "1001" },
        }),
      )
      .mockRejectedValueOnce(new Error('No method "addPart" found'));

    const result = await service.dryRunScript(script, ["500"], "500");

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(result.ok).toBe(false);
    expect(result.failedStep).toEqual({
      index: 1,
      let: "call",
      target: "193696",
      method: "addPart",
      message: 'No method "addPart" found',
    });
    expect(result.steps.map((s) => s.method)).toEqual(["create"]);
    expect(result.wouldCreate).toEqual([rowFor("30")]);
    expect(events[events.length - 1]).toBe("rollback");
    // The steps that ran still get Submit's verdict (#1265).
    expect(result.validation).toMatchObject({ valid: true, checked: 1 });
  });

  it("names each failing fact of the totals by its UID (#1265)", async () => {
    invoke.mockResolvedValueOnce(
      resolvedWith({
        createdFacts: ["30", "31"],
        returnMap: { newEntity: "1" },
      }),
    );
    factService.checkBatch.mockResolvedValue({
      valid: false,
      message: "Batch validation failed: 1 of 2 facts failed validation",
      validationErrors: [{ index: 1, field: "role1", message: "no" }],
    });

    const result = await service.dryRunScript(
      [{ target: "1", method: "create" }],
      ["500"],
      "500",
    );

    expect(result.ok).toBe(true);
    expect(result.validation).toEqual({
      valid: false,
      message: "Batch validation failed: 1 of 2 facts failed validation",
      validationErrors: [
        { index: 1, fact_uid: "31", field: "role1", message: "no" },
      ],
      checked: 2,
    });
  });

  it("fails the step whose reference can't be filled in", async () => {
    invoke
      .mockResolvedValueOnce(
        resolvedWith({
          createdFacts: ["30"],
          returnMap: { newEntity: "1001" },
        }),
      )
      .mockResolvedValueOnce(
        resolvedWith({
          createdFacts: ["31"],
          returnMap: { newEntity: "1002" },
        }),
      );

    const result = await service.dryRunScript(script, ["500"], "500");

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(result.failedStep).toEqual({
      index: 2,
      target: "$call.part",
      method: "addParticipant",
      message:
        '$call.part: step "call" returned no "part" (it returned newEntity)',
    });
  });

  it("fails a named step that returned nothing to use", async () => {
    invoke.mockResolvedValueOnce(resolvedWith({ createdFacts: ["30"] }));

    const result = await service.dryRunScript(script, ["500"], "500");

    expect(result.failedStep).toMatchObject({
      index: 0,
      let: "trinity",
      target: "990013",
      message: "Returned nothing for later steps to use as $trinity",
    });
    expect(result.steps).toEqual([]);
  });

  it("passes a denial of the caller's access on as an error", async () => {
    invoke.mockRejectedValueOnce(new Error(CREATE_DENIED_MESSAGE));

    await expect(service.dryRunScript(script, ["500"], "500")).rejects.toThrow(
      CREATE_DENIED_MESSAGE,
    );
    expect(events).toEqual(["begin", "rollback"]);
  });

  it("refuses a script with a reference to a later step before running anything", async () => {
    await expect(
      service.dryRunScript(
        [
          { target: "$b", method: "m" },
          { let: "b", target: "1", method: "m" },
        ],
        ["500"],
        "500",
      ),
    ).rejects.toThrow('refers to $b, but no earlier step is named "b"');
    expect(graphService.runRolledBack).not.toHaveBeenCalled();
  });

  it("refuses a script that isn't one", async () => {
    await expect(
      service.dryRunScript([] as MethodScriptStep[], ["500"], "500"),
    ).rejects.toThrow("Invalid method script");
    await expect(
      service.dryRunScript(
        Array.from({ length: MAX_SCRIPT_STEPS + 1 }, () => ({
          target: "1",
          method: "m",
        })),
        ["500"],
        "500",
      ),
    ).rejects.toThrow("Invalid method script");
  });

  it("stops before the next step once the time budget is spent", async () => {
    let clock = 0;
    service.now = () => clock;
    invoke.mockImplementationOnce(async () => {
      clock = SCRIPT_TIME_BUDGET_MS;
      return resolvedWith({
        createdFacts: ["30"],
        returnMap: { newEntity: "1" },
      });
    });

    const result = await service.dryRunScript(script, ["500"], "500");

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(result.failedStep).toMatchObject({
      index: 1,
      message: `Time budget exceeded (${SCRIPT_TIME_BUDGET_MS / 1000} s) before this step`,
    });
    expect(result.steps).toHaveLength(1);
  });

  it("answers the run's key only when every step ran (#1276)", async () => {
    const steps: MethodScriptStep[] = [
      { target: "990013", method: "create", args: { name: "Trinity" } },
    ];
    invoke.mockImplementation(async () =>
      resolvedWith({ createdFacts: ["40"] }),
    );
    const ran = await service.dryRunScript(steps, ["500"], "500");
    const again = await service.dryRunScript(steps, ["500"], "500");

    expect(ran.key).toMatch(/^[0-9a-f]{64}$/);
    expect(again.key).toBe(ran.key);

    invoke.mockRejectedValueOnce(new Error("No such method"));
    const failed = await service.dryRunScript(steps, ["500"], "500");
    expect(failed.ok).toBe(false);
    expect(failed.key).toBeUndefined();
  });
});
