import {
  MAX_SCRIPT_STEPS,
  MethodActions,
  MethodDryRunScriptInputSchema,
  MethodDryRunScriptPayloadSchema,
  MethodDryRunScriptResultSchema,
  MethodScriptStepSchema,
  SCRIPT_REF,
  DryRunResultSchema,
  DryRunValidationSchema,
} from "../method";

describe("method:dry-run-script contract (#1264)", () => {
  const steps = [
    {
      let: "trinity",
      target: "990013",
      method: "create",
      args: { name: "Trinity", kindUid: "990013" },
    },
    {
      let: "call",
      target: "193696",
      method: "createOccurrence",
      args: { name: "the call", kindUid: "193696" },
    },
    {
      target: "$call",
      method: "addParticipant",
      args: { participantUid: "$trinity.newEntity" },
    },
  ];

  it("is a method action", () => {
    expect(MethodActions.DRY_RUN_SCRIPT).toBe("method:dry-run-script");
  });

  it("accepts the issue's example script", () => {
    expect(MethodDryRunScriptInputSchema.safeParse({ steps }).success).toBe(
      true,
    );
  });

  it("reads $name and $name.key as references, nothing else", () => {
    expect(SCRIPT_REF.exec("$call")?.slice(1, 3)).toEqual(["call", undefined]);
    expect(SCRIPT_REF.exec("$call.part")?.slice(1, 3)).toEqual([
      "call",
      "part",
    ]);
    expect(SCRIPT_REF.test("$5 fee")).toBe(false);
    expect(SCRIPT_REF.test("$call.part.uid")).toBe(false);
    expect(SCRIPT_REF.test("call")).toBe(false);
  });

  it("refuses a target that is neither a UID nor a reference", () => {
    for (const target of ["Trinity", 0, -3, 1.5, "$"]) {
      expect(
        MethodScriptStepSchema.safeParse({ target, method: "create" }).success,
      ).toBe(false);
    }
  });

  it("refuses an unknown step field and a bad `let` name", () => {
    expect(
      MethodScriptStepSchema.safeParse({
        target: "1",
        method: "create",
        params: {},
      }).success,
    ).toBe(false);
    expect(
      MethodScriptStepSchema.safeParse({
        let: "my call",
        target: "1",
        method: "create",
      }).success,
    ).toBe(false);
  });

  it("takes 1 to MAX_SCRIPT_STEPS steps", () => {
    const step = { target: "1", method: "create" };
    const parse = (n: number) =>
      MethodDryRunScriptInputSchema.safeParse({
        steps: Array.from({ length: n }, () => step),
      }).success;
    expect(parse(0)).toBe(false);
    expect(parse(MAX_SCRIPT_STEPS)).toBe(true);
    expect(parse(MAX_SCRIPT_STEPS + 1)).toBe(false);
  });

  it("needs the caller's collections on the way to Archivist", () => {
    expect(MethodDryRunScriptPayloadSchema.safeParse({ steps }).success).toBe(
      false,
    );
    expect(
      MethodDryRunScriptPayloadSchema.safeParse({
        steps,
        visibleCollections: ["1000000000"],
        defaultCollectionId: "1000000000",
        isAdmin: false,
      }).success,
    ).toBe(true);
  });

  it("answers per step, and names a failed step", () => {
    expect(
      MethodDryRunScriptResultSchema.safeParse({
        ok: false,
        steps: [
          {
            index: 0,
            let: "trinity",
            target: "990013",
            method: "create",
            wouldCreate: [{ fact_uid: "2000000001" }],
            wouldDelete: [],
            values: { newEntity: "1000000501" },
          },
        ],
        failedStep: {
          index: 1,
          let: "call",
          target: "193696",
          method: "createOccurrence",
          message: "No method found",
        },
        wouldCreate: [{ fact_uid: "2000000001" }],
        wouldDelete: [],
      }).success,
    ).toBe(true);
  });

  describe("the validation verdict (#1265)", () => {
    const failing = {
      valid: false,
      checked: 2,
      validationErrors: [
        {
          index: 1,
          fact_uid: "2000000002",
          rel_type_uid: "5644",
          field: "role2",
          expected: "participant",
          actual: "a role",
          message: "can't play role2",
        },
      ],
    };

    it("has Submit's shape plus how many facts were checked", () => {
      expect(DryRunValidationSchema.safeParse(failing).success).toBe(true);
      expect(
        DryRunValidationSchema.safeParse({ valid: true, validationErrors: [] })
          .success,
      ).toBe(false);
    });

    it("rides on both dry runs' answers, and is optional", () => {
      const single = { wouldCreate: [], wouldDelete: [] };
      expect(DryRunResultSchema.safeParse(single).success).toBe(true);
      expect(
        DryRunResultSchema.safeParse({ ...single, validation: failing })
          .success,
      ).toBe(true);
      expect(
        MethodDryRunScriptResultSchema.safeParse({
          ok: true,
          steps: [],
          ...single,
          validation: failing,
        }).success,
      ).toBe(true);
    });
  });
});
