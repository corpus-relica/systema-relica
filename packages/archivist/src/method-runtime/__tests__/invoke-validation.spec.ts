import {
  INVOKE_TIME_LIMIT_MS,
  MethodRuntimeService,
} from "../method-runtime.service";
import {
  METHOD_WRITES_REFUSED,
  MethodWritesRefused,
  refusalMessage,
} from "../invoke-refusal";
import { Uid } from "@relica/types";

/**
 * #1266: a real invoke writes only what Submit would accept. Its created
 * facts go through Submit's check (FactService.checkBatch) inside the
 * committing scope, before the COMMIT; a failing verdict, or a check that
 * can't run, throws and the scope rolls everything back.
 */
describe("MethodRuntimeService.invoke passes Submit's check (#1266)", () => {
  let service: MethodRuntimeService;
  let events: string[];
  let graphService: { runCommitted: jest.Mock; execQuery: jest.Mock };
  let factService: { checkBatch: jest.Mock };
  let run: jest.SpyInstance;

  /** Fact rows by UID; a UID listed in `gone` has no row (deleted again). */
  let gone: Uid[];
  const row = (uid: Uid) => ({
    fact_uid: uid,
    lh_object_uid: "1001",
    lh_object_name: "Neo",
    rel_type_uid: "5754",
    rel_type_name: "is related to",
    rh_object_uid: "1002",
    rh_object_name: "Trinity",
  });

  /** runCommitted as GraphServicePg runs it: the body, then verify, then COMMIT. */
  const committing = jest.fn(
    async (
      fn: () => Promise<unknown>,
      options: { verify?: (result: unknown) => Promise<void> } = {},
    ) => {
      events.push("begin");
      try {
        const value = await fn();
        await options.verify?.(value);
        events.push("commit");
        return value;
      } catch (error) {
        events.push("rollback");
        throw error;
      }
    },
  );

  beforeEach(() => {
    events = [];
    gone = [];
    graphService = {
      runCommitted: committing,
      execQuery: jest.fn(async (_sql: string, [uids]: Uid[][]) =>
        uids.filter((uid) => !gone.includes(uid)).map(row),
      ),
    };
    committing.mockClear();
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
    run = jest.spyOn(service as any, "_invoke").mockResolvedValue({
      type: "passthrough",
      raw: { createdFacts: ["30", "31", "30"], deletedFacts: [] },
    });
  });

  const invoke = () => service.invoke("1001", "relate", {}, ["500"], "500");

  it("commits what Submit's check accepts, checking every created fact once", async () => {
    await expect(invoke()).resolves.toMatchObject({ type: "passthrough" });

    expect(events).toEqual(["begin", "commit"]);
    expect(factService.checkBatch).toHaveBeenCalledTimes(1);
    expect(
      factService.checkBatch.mock.calls[0][0].map((f: any) => f.fact_uid),
    ).toEqual(["30", "31"]);
    expect(graphService.runCommitted.mock.calls[0][1]).toEqual({
      timeoutMs: INVOKE_TIME_LIMIT_MS,
      verify: expect.any(Function),
    });
  });

  it("refuses with the reasons and rolls back when a fact fails", async () => {
    factService.checkBatch.mockResolvedValue({
      valid: false,
      message: "Batch validation failed",
      validationErrors: [
        {
          index: 1,
          ...row("31"),
          field: "role1",
          message: "(Neo) can't play role1 (relator physical object)",
        },
      ],
    });

    const refusal = await invoke().catch((error) => error);

    expect(refusal).toBeInstanceOf(MethodWritesRefused);
    expect(refusal.message).toBe(
      [
        METHOD_WRITES_REFUSED,
        "Neo / is related to / Trinity: (Neo) can't play role1 (relator physical object)",
      ].join("\n"),
    );
    expect(refusal.validation).toMatchObject({
      valid: false,
      checked: 2,
      validationErrors: [{ fact_uid: "31", field: "role1" }],
    });
    expect(events).toEqual(["begin", "rollback"]);
  });

  it("refuses when the check itself fails (fail closed)", async () => {
    factService.checkBatch.mockRejectedValue(new Error("pool exhausted"));

    await expect(invoke()).rejects.toThrow(
      `${METHOD_WRITES_REFUSED}\nValidation error: pool exhausted`,
    );
    expect(events).toEqual(["begin", "rollback"]);
  });

  it("doesn't check a fact the run created and deleted again", async () => {
    gone = ["31"];

    await invoke();

    expect(
      factService.checkBatch.mock.calls[0][0].map((f: any) => f.fact_uid),
    ).toEqual(["30"]);
  });

  it("has nothing to check when the method created nothing", async () => {
    run.mockResolvedValue({
      type: "passthrough",
      raw: { createdFacts: [], deletedFacts: ["77"] },
    });

    await invoke();

    expect(factService.checkBatch).not.toHaveBeenCalled();
    expect(events).toEqual(["begin", "commit"]);
  });
});

describe("refusalMessage (#1266)", () => {
  const error = (n: number) => ({
    index: n,
    fact_uid: String(2000 + n),
    lh_object_uid: "1",
    rel_type_uid: "5754",
    rh_object_uid: "2",
    message: `reason ${n}`,
  });

  it("lists the first 10 refused facts, then how many more", () => {
    const message = refusalMessage({
      valid: false,
      validationErrors: Array.from({ length: 13 }, (_, n) => error(n)),
      checked: 13,
    });
    const lines = message.split("\n");

    expect(lines[0]).toBe(METHOD_WRITES_REFUSED);
    expect(lines).toHaveLength(12);
    expect(lines[1]).toBe("1 / 5754 / 2: reason 0");
    expect(lines[10]).toBe("1 / 5754 / 2: reason 9");
    expect(lines[11]).toBe("and 3 more");
  });

  it("gives the check's own message when it has no per-fact errors", () => {
    expect(
      refusalMessage({
        valid: false,
        message: "Validation error: pool exhausted",
        validationErrors: [],
        checked: 0,
      }),
    ).toBe(`${METHOD_WRITES_REFUSED}\nValidation error: pool exhausted`);
  });
});
