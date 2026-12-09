import { MethodRuntimeService } from "../method-runtime.service";
import { Uid } from "@relica/types";

/**
 * #1046: dryRunInvoke runs the method inside GraphServicePg.runRolledBack.
 * The created rows are read before the rollback and the deleted rows after
 * it, so both come back as full rows and nothing persists.
 */
describe("MethodRuntimeService.dryRunInvoke (#1046)", () => {
  let service: MethodRuntimeService;
  let events: string[];
  let phase: "outside" | "in-scope" | "rolled-back";
  let graphService: { runRolledBack: jest.Mock; execQuery: jest.Mock };
  let interpreter: { execute: jest.Mock };
  let resolutionService: { resolve: jest.Mock };
  let factService: { checkBatch: jest.Mock };

  // Rows that exist in the database the caller would see after the run:
  // pre-existing facts only. Fact 30 was created by the run.
  const committed = new Set(["10", "11"]);
  const created = new Set(["30"]);

  const rowFor = (uid: Uid) => ({
    fact_uid: uid,
    lh_object_uid: "1",
    rel_type_uid: "5025",
    rh_object_uid: "2",
  });

  beforeEach(() => {
    events = [];
    phase = "outside";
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
      execQuery: jest.fn(async (_sql: string, [uid]: Uid[]) => {
        events.push(`read ${uid} ${phase}`);
        // Inside the scope the run's own writes are visible and its deletes
        // are gone; after the rollback it is the other way round.
        const exists =
          phase === "in-scope"
            ? created.has(uid)
            : committed.has(uid) && !created.has(uid);
        return exists ? [rowFor(uid)] : [];
      }),
    };
    interpreter = { execute: jest.fn() };
    resolutionService = { resolve: jest.fn() };
    factService = {
      checkBatch: jest.fn(async (facts: any[]) => {
        events.push(`check ${facts.map((f) => f.fact_uid)} ${phase}`);
        return { valid: true, validationErrors: [] };
      }),
    };
    service = new MethodRuntimeService(
      {} as any,
      interpreter as any,
      factService as any,
      {} as any,
      {} as any,
      {} as any,
      graphService as any,
      resolutionService as any,
      {} as any,
    );
  });

  const resolvedWith = (raw: Record<string, unknown>) => ({
    type: "resolved",
    returnMap: { value: 30 },
    raw,
  });

  it("runs the method in the scope and returns full created and deleted rows", async () => {
    jest.spyOn(service, "invoke").mockImplementation(async () => {
      events.push(`invoke ${phase}`);
      return resolvedWith({
        createdFacts: ["30", "30"],
        deletedFacts: ["10", "11", "10"],
      }) as any;
    });

    const result = await service.dryRunInvoke(
      "5",
      "setValue",
      {},
      ["500"],
      "500",
    );

    expect(events).toEqual([
      "begin",
      "invoke in-scope",
      "read 30 in-scope",
      "check 30 in-scope",
      "rollback",
      "read 10 rolled-back",
      "read 11 rolled-back",
    ]);
    expect(result.wouldCreate).toEqual([rowFor("30")]);
    expect(result.wouldDelete).toEqual([rowFor("10"), rowFor("11")]);
    expect(result.returnMap).toEqual({ value: 30 });
    expect(result.validation).toEqual({
      valid: true,
      validationErrors: [],
      checked: 1,
    });
  });

  it("leaves out a fact the run created and then deleted", async () => {
    jest
      .spyOn(service, "invoke")
      .mockResolvedValue(
        resolvedWith({ createdFacts: [], deletedFacts: ["30"] }) as any,
      );

    const result = await service.dryRunInvoke("5", "m", {}, ["500"], "500");

    expect(result.wouldDelete).toEqual([]);
  });

  it("rolls back and rethrows when the method throws, reading nothing", async () => {
    jest
      .spyOn(service, "invoke")
      .mockRejectedValue(new Error("assert reclassificationValid failed"));

    await expect(
      service.dryRunInvoke("5", "m", {}, ["500"], "500"),
    ).rejects.toThrow("assert reclassificationValid failed");
    expect(events).toEqual(["begin", "rollback"]);
    expect(graphService.execQuery).not.toHaveBeenCalled();
  });

  it("runs a DSL override through the interpreter inside the scope", async () => {
    jest
      .spyOn(service as any, "resolveDispatchChain")
      .mockResolvedValue({ kindUid: "40" });
    interpreter.execute.mockImplementation(async (_dsl, ctx) => {
      events.push(`execute ${phase}`);
      expect(ctx).toMatchObject({
        entityUid: "5",
        kindUid: "40",
        defaultCollectionId: "500",
        isAdmin: true,
      });
      return { createdFacts: ["30"], deletedFacts: [] };
    });
    resolutionService.resolve.mockImplementation(async (raw) => {
      events.push(`resolve ${phase}`);
      return resolvedWith(raw);
    });

    const result = await service.dryRunInvoke(
      "5",
      "draft",
      {},
      ["500"],
      "500",
      undefined,
      "let $x = $entityUid.$entityName",
      true,
    );

    expect(events.slice(0, 3)).toEqual([
      "begin",
      "execute in-scope",
      "resolve in-scope",
    ]);
    expect(result.wouldCreate).toEqual([rowFor("30")]);
  });

  describe("Submit's verdict on wouldCreate (#1265)", () => {
    beforeEach(() => {
      jest
        .spyOn(service, "invoke")
        .mockResolvedValue(
          resolvedWith({ createdFacts: ["30"], deletedFacts: [] }) as any,
        );
    });

    it("checks copies of the created rows, and names each failing fact", async () => {
      factService.checkBatch.mockImplementation(async (facts: any[]) => {
        facts[0].rel_type_name = "filled in";
        return {
          valid: false,
          message: "Batch validation failed: 1 of 1 facts failed validation",
          validationErrors: [
            { index: 0, field: "role2", message: "can't play role2" },
          ],
        };
      });

      const result = await service.dryRunInvoke("5", "m", {}, ["500"], "500");

      expect(result.validation).toEqual({
        valid: false,
        message: "Batch validation failed: 1 of 1 facts failed validation",
        validationErrors: [
          {
            index: 0,
            fact_uid: "30",
            field: "role2",
            message: "can't play role2",
          },
        ],
        checked: 1,
      });
      // Report only, and the answer's rows are not the checked copies.
      expect(result.wouldCreate).toEqual([rowFor("30")]);
    });

    it("answers valid without checking when nothing would be created", async () => {
      jest
        .spyOn(service, "invoke")
        .mockResolvedValue(
          resolvedWith({ createdFacts: [], deletedFacts: ["10"] }) as any,
        );

      const result = await service.dryRunInvoke("5", "m", {}, ["500"], "500");

      expect(result.validation).toEqual({
        valid: true,
        validationErrors: [],
        checked: 0,
      });
      expect(factService.checkBatch).not.toHaveBeenCalled();
    });

    it("reports a check that fails outright, and still answers", async () => {
      factService.checkBatch.mockRejectedValue(new Error("lookup failed"));

      const result = await service.dryRunInvoke("5", "m", {}, ["500"], "500");

      expect(result.wouldCreate).toEqual([rowFor("30")]);
      expect(result.validation).toEqual({
        valid: false,
        message: "Validation error: lookup failed",
        validationErrors: [],
        checked: 0,
      });
    });
  });
});
