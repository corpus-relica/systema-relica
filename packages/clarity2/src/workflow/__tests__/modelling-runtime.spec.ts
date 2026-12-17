import { describe, it, expect, jest } from "@jest/globals";
import type { EntityRef, RowValue } from "@relica/types";
import { SessionNotFoundError } from "../session/modelling-runtime";
import { caller, fakeWriter, kg, setup, SCOPE } from "./session-fixtures";

// The modelling session runtime (#1157): a person defines one concept step by
// step, with nested "define new"; the payloads go through the forms' writers.

const BICYCLE = kg("1000000500", "bicycle");
const BATTERY = kg("1000000600", "battery");

/** Walk DNKPO from "What it is" to the last step without filling anything else. */
async function toLastStep(runtime: any, sessionId: string, who = caller()) {
  let vm = await runtime.get(sessionId, who);
  if (!vm.currentStep.skippable) {
    vm = await runtime.apply(sessionId, { type: "NEXT" }, who);
  }
  while (!vm.isTerminalStep) {
    vm = await runtime.apply(sessionId, { type: "SKIP" }, who);
  }
  return vm;
}

async function startEbike(runtime: any, who = caller()) {
  return runtime.init(
    "DNKPO",
    {
      "dnkpo-what": {
        name: "e-bike",
        supertype: BICYCLE,
        definition: "that has a motor",
      },
    },
    who,
  );
}

describe("ModellingRuntime", () => {
  describe("starting a session", () => {
    it("lists the procedures with what they fill", () => {
      const { runtime } = setup();
      const ids = runtime.listProcedures().map((p) => p.id);
      expect(ids).toEqual(["DNKPO", "DNKA", "DNKR", "DNKRel", "DNKO"]);
      expect(runtime.listProcedures()[0]).toMatchObject({
        payloadType: "kind-of-physical-object",
        category: "physical-object",
        rootable: true,
      });
    });

    it("pre-fills any step, by step and field (#1161)", async () => {
      const { runtime } = setup();
      const { sessionId, viewModel } = await runtime.init(
        "DNKPO",
        {
          "dnkpo-what": {
            name: "e-bike",
            supertype: BICYCLE,
            definition: "that has a motor",
          },
          "dnkpo-names": { abbreviations: ["ebike"] },
        },
        caller(),
      );
      expect(viewModel.stepNumber).toBe(1);
      expect(viewModel.stack[0].subjectName).toBe("e-bike");
      const names = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      expect(
        names.resolvedFields.find((f) => f.spec.id === "abbreviations")
          ?.currentValue,
      ).toEqual(["ebike"]);
    });

    it("refuses a pre-fill for a step or field that does not exist", async () => {
      const { runtime } = setup();
      await expect(
        runtime.init("DNKPO", { nowhere: { name: "x" } }, caller()),
      ).rejects.toThrow('No step "nowhere"');
      await expect(
        runtime.init("DNKPO", { "dnkpo-what": { colour: "x" } }, caller()),
      ).rejects.toThrow('has no field "colour"');
    });

    it("refuses a caller with no collections: nothing is read unscoped (#990)", async () => {
      const { runtime } = setup();
      await expect(
        runtime.init("DNKPO", undefined, {
          actor: { userId: "7", kind: "user" },
          readContext: { visibleCollections: [] },
        }),
      ).rejects.toThrow("visible collections");
    });

    it("previews the session from the start", async () => {
      const { runtime, writer } = setup();
      const { viewModel } = await startEbike(runtime);
      expect(viewModel.preview?.key).toBeTruthy();
      expect(viewModel.preview?.facts[0]).toMatchObject({
        lh_object_uid: "1",
        lh_object_name: "e-bike",
        rh_object_uid: BICYCLE.uid,
      });
      expect((writer as any).models[0].supertypes).toEqual([BICYCLE.uid]);
    });
  });

  describe("ownership (#1159)", () => {
    it("answers another user exactly as for an unknown session", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      const other = caller("8");
      await expect(runtime.get(sessionId, other)).rejects.toThrow(
        SessionNotFoundError,
      );
      await expect(
        runtime.apply(sessionId, { type: "NEXT" }, other),
      ).rejects.toThrow("Session not found");
      await expect(runtime.abort(sessionId, other)).rejects.toThrow(
        "Session not found",
      );
      await expect(
        runtime.commit(
          sessionId,
          { previewKey: "x", collection: { uid: "1", name: "" } },
          other,
          async () => [],
        ),
      ).rejects.toThrow("Session not found");
      await expect(runtime.get("no-such-session", caller())).rejects.toThrow(
        "Session not found",
      );
      // The owner still has it
      await expect(runtime.get(sessionId, caller())).resolves.toMatchObject({
        sessionId,
      });
    });

    it("lists only the caller's own sessions", async () => {
      const { runtime } = setup();
      await startEbike(runtime);
      await startEbike(runtime, caller("8"));
      const mine = await runtime.list(caller());
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        procedureId: "DNKPO",
        subjectName: "e-bike",
        currentStepLabel: "What it is",
        status: "in-progress",
      });
    });

    it("records who made each change (#1161)", async () => {
      const { runtime, store } = setup();
      const { sessionId } = await startEbike(runtime);
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "definition",
          value: "that has a motor",
          fromProposalId: "p1",
        },
        caller(),
      );
      const record = await store.get(sessionId);
      expect(record?.history.map((h) => h.event)).toEqual([
        "INIT",
        "SET_FIELD",
      ]);
      expect(record?.history[1]).toMatchObject({
        actor: { userId: "7", kind: "user" },
        fieldId: "definition",
        fromProposalId: "p1",
      });
    });
  });

  describe("driving a session", () => {
    it("refuses NEXT while a required field is empty, naming it", async () => {
      const { runtime } = setup();
      const { sessionId } = await runtime.init("DNKPO", undefined, caller());
      const vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      expect(vm.currentStep.id).toBe("dnkpo-what");
      expect(vm.validationIssues.map((i) => i.fieldId)).toEqual([
        "name",
        "supertype",
        "definition",
      ]);
    });

    it("refuses a field that is not on the step, and a list for a single value", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      await expect(
        runtime.apply(
          sessionId,
          { type: "SET_FIELD", fieldId: "codes", value: [] },
          caller(),
        ),
      ).rejects.toThrow('has no field "codes"');
      await expect(
        runtime.apply(
          sessionId,
          { type: "SET_FIELD", fieldId: "name", value: ["a"] },
          caller(),
        ),
      ).rejects.toThrow("takes one value");
    });

    it("marks the preview stale after a change on the step, fresh after moving on", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      let vm = await runtime.apply(
        sessionId,
        { type: "SET_FIELD", fieldId: "name", value: "pedelec" },
        caller(),
      );
      expect(vm.preview?.stale).toBe(true);
      vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      expect(vm.preview?.stale).toBeUndefined();
      expect(vm.preview?.facts[0].lh_object_name).toBe("pedelec");
    });

    it("keeps values when going back, and does nothing on the root's first step (#1161)", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      await runtime.apply(sessionId, { type: "NEXT" }, caller());
      await runtime.apply(
        sessionId,
        { type: "SET_FIELD", fieldId: "synonyms", value: ["pedelec"] },
        caller(),
      );
      await runtime.apply(sessionId, { type: "BACK" }, caller());
      let vm = await runtime.apply(sessionId, { type: "BACK" }, caller());
      expect(vm.currentStep.id).toBe("dnkpo-what");
      expect(vm.isFirstStepOfRoot).toBe(true);
      vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      expect(
        vm.resolvedFields.find((f) => f.spec.id === "synonyms")?.currentValue,
      ).toEqual(["pedelec"]);
    });

    it("drops what a skipped step held", async () => {
      const { runtime, writer } = setup();
      const { sessionId } = await startEbike(runtime);
      await runtime.apply(sessionId, { type: "NEXT" }, caller());
      await runtime.apply(
        sessionId,
        { type: "SET_FIELD", fieldId: "synonyms", value: ["pedelec"] },
        caller(),
      );
      await runtime.apply(sessionId, { type: "SKIP" }, caller());
      const last = (writer as any).models.at(-1);
      expect(last.alt_names.synonyms).toEqual([]);
    });

    it("refuses SKIP on a step that must be filled", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      await expect(
        runtime.apply(sessionId, { type: "SKIP" }, caller()),
      ).rejects.toThrow("can't be skipped");
    });
  });

  describe("defining something new along the way (#1163)", () => {
    async function toParts(runtime: any) {
      const started = await startEbike(runtime);
      for (let i = 0; i < 3; i++) {
        await runtime.apply(
          started.sessionId,
          { type: i === 0 ? "NEXT" : "SKIP" },
          caller(),
        );
      }
      const vm = await runtime.get(started.sessionId, caller());
      expect(vm.currentStep.id).toBe("dnkpo-parts");
      return started.sessionId;
    }

    it("pushes a child for a row cell, and its new kind comes back into that cell", async () => {
      const { runtime } = setup();
      const sessionId = await toParts(runtime);
      let vm = await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-components",
          procedureId: "DNKPO",
          target: { column: "part" },
          name: "hub motor",
        },
        caller(),
      );
      expect(vm.stack.map((f) => f.procedureId)).toEqual(["DNKPO", "DNKPO"]);
      expect(vm.activeFrame.subjectName).toBe("hub motor");
      expect(vm.drafts.map((d) => d.name)).toEqual(["e-bike", "hub motor"]);

      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "supertype",
          value: kg("1000000700", "electric motor"),
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "definition",
          value: "that turns the wheel",
        },
        caller(),
      );
      vm = await runtime.get(sessionId, caller());
      for (let guard = 0; vm.stack.length > 1; guard++) {
        if (guard > 20) throw new Error("child never returned");
        vm = await runtime.apply(
          sessionId,
          { type: vm.currentStep.skippable ? "SKIP" : "NEXT" },
          caller(),
        );
      }
      expect(vm.currentStep.id).toBe("dnkpo-parts");
      const rows = vm.resolvedFields[0].currentValue as RowValue[];
      expect((rows[0].part as EntityRef).name).toBe("hub motor");
      expect((rows[0].part as EntityRef).isDraft).toBe(true);
      expect(vm.drafts.find((d) => d.name === "hub motor")?.complete).toBe(
        true,
      );
    });

    it("writes the child first, the parent referring to it by the child's temp UID", async () => {
      const writer = fakeWriter();
      const { runtime } = setup({ writer });
      const sessionId = await toParts(runtime);
      await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-components",
          procedureId: "DNKPO",
          target: { column: "part" },
          name: "hub motor",
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "supertype",
          value: kg("1000000700", "electric motor"),
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "definition",
          value: "that turns the wheel",
        },
        caller(),
      );
      let vm = await runtime.get(sessionId, caller());
      for (let guard = 0; vm.stack.length > 1; guard++) {
        if (guard > 20) throw new Error("child never returned");
        vm = await runtime.apply(
          sessionId,
          { type: vm.currentStep.skippable ? "SKIP" : "NEXT" },
          caller(),
        );
      }
      const facts = vm.preview!.facts;
      const child = facts.find(
        (f) => f.lh_object_name === "hub motor" && f.rel_type_uid === "1146",
      )!;
      const parent = facts.find((f) => f.lh_object_name === "e-bike")!;
      const part = facts.find((f) => f.rel_type_uid === "5519")!;
      expect(child.lh_object_uid).toBe("1");
      expect(parent.lh_object_uid).toBe("2"); // the next temp after the child
      expect(part.lh_object_uid).toBe(child.lh_object_uid);
      expect(part.rh_object_uid).toBe(parent.lh_object_uid);
    });

    it("discards a child when going back past its first step", async () => {
      const { runtime } = setup();
      const sessionId = await toParts(runtime);
      await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-components",
          procedureId: "DNKPO",
          target: { column: "part" },
          name: "hub motor",
        },
        caller(),
      );
      const vm = await runtime.apply(sessionId, { type: "BACK" }, caller());
      expect(vm.stack).toHaveLength(1);
      expect(vm.drafts.map((d) => d.name)).toEqual(["e-bike"]);
    });

    it("drops a finished child once nothing refers to it", async () => {
      const { runtime } = setup();
      const sessionId = await toParts(runtime);
      await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-components",
          procedureId: "DNKPO",
          target: { column: "part" },
          name: "hub motor",
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "supertype",
          value: kg("1000000700", "electric motor"),
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "definition",
          value: "that turns the wheel",
        },
        caller(),
      );
      let vm = await runtime.get(sessionId, caller());
      for (let guard = 0; vm.stack.length > 1; guard++) {
        if (guard > 20) throw new Error("child never returned");
        vm = await runtime.apply(
          sessionId,
          { type: vm.currentStep.skippable ? "SKIP" : "NEXT" },
          caller(),
        );
      }
      vm = await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "defining-components",
          value: [{ part: BATTERY }],
        },
        caller(),
      );
      expect(vm.drafts.map((d) => d.name)).toEqual(["e-bike"]);
    });

    it("refuses a child procedure the field does not offer", async () => {
      const { runtime } = setup();
      const sessionId = await toParts(runtime);
      await expect(
        runtime.apply(
          sessionId,
          {
            type: "PUSH_CHILD",
            fieldId: "defining-components",
            procedureId: "DNKR",
            target: { column: "part" },
          },
          caller(),
        ),
      ).rejects.toThrow("can't define a new one with DNKR");
    });

    it("offers a finished child as a candidate where its category fits", async () => {
      const { runtime } = setup();
      const sessionId = await toParts(runtime);
      await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-components",
          procedureId: "DNKPO",
          target: { column: "part" },
          name: "hub motor",
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "supertype",
          value: kg("1000000700", "electric motor"),
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "definition",
          value: "that turns the wheel",
        },
        caller(),
      );
      let vm = await runtime.get(sessionId, caller());
      for (let guard = 0; vm.stack.length > 1; guard++) {
        if (guard > 20) throw new Error("child never returned");
        vm = await runtime.apply(
          sessionId,
          { type: vm.currentStep.skippable ? "SKIP" : "NEXT" },
          caller(),
        );
      }
      const parts = vm.resolvedFields[0].columnCandidates?.part ?? [];
      expect(parts.map((c) => [c.name, c.source])).toEqual([
        ["hub motor", "draft"],
      ]);
    });
  });

  describe("commit (#1163)", () => {
    it("writes the reviewed preview to the chosen collection, then the session is gone", async () => {
      const { runtime, store } = setup();
      const { sessionId } = await startEbike(runtime);
      const vm = await toLastStep(runtime, sessionId);
      const pending = await runtime.apply(
        sessionId,
        { type: "SKIP" },
        caller(),
      );
      expect(pending.status).toBe("pending-commit");
      expect(vm.isTerminalStep).toBe(true);

      let written: any[] = [];
      const persisted = await runtime.commit(
        sessionId,
        {
          previewKey: pending.preview!.key,
          collection: { uid: "1000000000", name: "" },
        },
        caller(),
        async (facts) => {
          written = facts;
          return facts.map((f, i) => ({ ...f, fact_uid: `${2000000000 + i}` }));
        },
      );
      expect(persisted).toHaveLength(1);
      expect(written[0]).toMatchObject({
        lh_object_name: "e-bike",
        collection_uid: "1000000000",
      });
      expect(await store.get(sessionId)).toBeUndefined();
    });

    it("refuses a commit whose preview is out of date, and keeps the session", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      await toLastStep(runtime, sessionId);
      await runtime.apply(sessionId, { type: "SKIP" }, caller());
      await expect(
        runtime.commit(
          sessionId,
          { previewKey: "stale", collection: { uid: "1", name: "" } },
          caller(),
          async () => [],
        ),
      ).rejects.toThrow("changed since you reviewed it");
      await expect(runtime.get(sessionId, caller())).resolves.toMatchObject({
        status: "pending-commit",
      });
    });

    it("refuses a commit before the procedure is finished", async () => {
      const { runtime } = setup();
      const { sessionId, viewModel } = await startEbike(runtime);
      await expect(
        runtime.commit(
          sessionId,
          {
            previewKey: viewModel.preview!.key,
            collection: { uid: "1", name: "" },
          },
          caller(),
          async () => [],
        ),
      ).rejects.toThrow("Finish the procedure first");
    });

    it("refuses a commit while the checks list errors", async () => {
      const { runtime } = setup({
        writer: fakeWriter(["Defining aspect 1: pick its value."]),
      });
      const { sessionId } = await startEbike(runtime);
      await toLastStep(runtime, sessionId);
      const pending = await runtime.apply(
        sessionId,
        { type: "SKIP" },
        caller(),
      );
      await expect(
        runtime.commit(
          sessionId,
          {
            previewKey: pending.preview!.key,
            collection: { uid: "1", name: "" },
          },
          caller(),
          async () => [],
        ),
      ).rejects.toThrow("pick its value");
    });

    it("refuses before writing when Archivist's dry run rejects a fact (#1261)", async () => {
      const { runtime, checker } = setup();
      const { sessionId } = await startEbike(runtime);
      await toLastStep(runtime, sessionId);
      const pending = await runtime.apply(
        sessionId,
        { type: "SKIP" },
        caller(),
      );
      checker.checkFacts.mockResolvedValue({
        status: "checked",
        valid: false,
        message: "Batch validation failed: 1 of 1 facts failed validation",
        validationErrors: [
          {
            index: 0,
            lh_object_name: "e-bike",
            rel_type_name: "is a specialization of",
            rh_object_name: "bicycle",
            message: "role not playable",
          },
        ] as any,
      } as any);
      const persist = jest.fn(async () => [] as any[]);
      await expect(
        runtime.commit(
          sessionId,
          {
            previewKey: pending.preview!.key,
            collection: { uid: "1", name: "" },
          },
          caller(),
          persist,
        ),
      ).rejects.toThrow(
        "fact 1 (e-bike / is a specialization of / bicycle): role not playable",
      );
      expect(persist).not.toHaveBeenCalled();
      await expect(runtime.get(sessionId, caller())).resolves.toMatchObject({
        status: "pending-commit",
      });
    });

    it("still commits when Archivist's dry run couldn't run (#1261)", async () => {
      const { runtime, checker } = setup();
      const { sessionId } = await startEbike(runtime);
      await toLastStep(runtime, sessionId);
      const pending = await runtime.apply(
        sessionId,
        { type: "SKIP" },
        caller(),
      );
      checker.checkFacts.mockResolvedValue({
        status: "unavailable",
        message: "timeout",
        validationErrors: [],
      } as any);
      const persisted = await runtime.commit(
        sessionId,
        {
          previewKey: pending.preview!.key,
          collection: { uid: "1", name: "" },
        },
        caller(),
        async (facts) => facts,
      );
      expect(persisted).toHaveLength(1);
    });

    it("keeps the session waiting when Archivist rejects the batch", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      await toLastStep(runtime, sessionId);
      const pending = await runtime.apply(
        sessionId,
        { type: "SKIP" },
        caller(),
      );
      await expect(
        runtime.commit(
          sessionId,
          {
            previewKey: pending.preview!.key,
            collection: { uid: "1", name: "" },
          },
          caller(),
          async () => {
            throw new Error(
              "Batch validation failed: fact 1: role not playable",
            );
          },
        ),
      ).rejects.toThrow("role not playable");
      await expect(runtime.get(sessionId, caller())).resolves.toMatchObject({
        status: "pending-commit",
      });
    });
  });

  describe("the store (#1160)", () => {
    it("restores a session mid-procedure, child open, to the same view model", async () => {
      const { runtime, store } = setup();
      const { sessionId } = await startEbike(runtime);
      await runtime.apply(sessionId, { type: "NEXT" }, caller());
      await runtime.apply(sessionId, { type: "SKIP" }, caller());
      await runtime.apply(sessionId, { type: "SKIP" }, caller());
      const before = await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-components",
          procedureId: "DNKPO",
          target: { column: "part" },
          name: "hub motor",
        },
        caller(),
      );
      const record = await store.get(sessionId);
      // Everything is plain data
      expect(JSON.parse(JSON.stringify(record))).toEqual(record);
      const after = await runtime.get(sessionId, caller());
      expect(after).toEqual(before);
    });

    it("forgets a session nobody changed for a day", async () => {
      // The runtime's own store runs on the real clock, so the session must
      // be made "now": a fixed date expires it there a day later.
      let now = Date.now();
      const { runtime } = setup({ now: () => new Date(now) });
      const { InMemorySessionStore } = await import("../session/session-store");
      const store = new InMemorySessionStore(24 * 3600 * 1000, () => now);
      const { sessionId } = await startEbike(runtime);
      const record = await (runtime as any).store.get(sessionId);
      await store.save(record);
      now += 24 * 3600 * 1000 + 1;
      expect(await store.get(sessionId)).toBeUndefined();
    });
  });

  it("sends no candidate list for a field picked by search (#1169)", async () => {
    const { runtime, graph } = setup();
    const { viewModel } = await startEbike(runtime);
    const supertype = viewModel.resolvedFields.find(
      (f) => f.spec.id === "supertype",
    )!;
    expect(supertype.candidates).toEqual([]);
    expect(supertype.spec.sources[0]).toMatchObject({
      kind: "search",
      search: { type: "constraint", uid: "730044" },
    });
    expect(graph.executeGEL).not.toHaveBeenCalled();
  });

  it("offers the supertype's discriminating aspects as suggestions, scoped", async () => {
    const { runtime, graph } = setup();
    graph.executeGEL.mockImplementation(async (patterns: string[]) =>
      patterns[0].includes("5652") ? [kg("550010", "drive")] : [],
    );
    const { sessionId } = await startEbike(runtime);
    await runtime.apply(sessionId, { type: "NEXT" }, caller());
    const vm = await runtime.apply(sessionId, { type: "SKIP" }, caller());
    expect(vm.currentStep.id).toBe("dnkpo-aspects");
    const aspect = vm.resolvedFields[0].columnCandidates?.aspect ?? [];
    expect(aspect.map((c) => [c.name, c.rationale])).toEqual([
      ["drive", "bicycle tells its subtypes apart by it"],
    ]);
  });

  describe("values must fit their field (review)", () => {
    it("refuses an object for a text field and a typed name where only a pick will do", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      await expect(
        runtime.apply(
          sessionId,
          { type: "SET_FIELD", fieldId: "definition", value: { x: 1 } as any },
          caller(),
        ),
      ).rejects.toThrow("takes text");
      await expect(
        runtime.apply(
          sessionId,
          { type: "SET_FIELD", fieldId: "supertype", value: "bicycle" },
          caller(),
        ),
      ).rejects.toThrow("not a typed name");
    });

    it("refuses a draft that isn't finished, or the frame's own subject", async () => {
      const { runtime } = setup();
      const { sessionId, viewModel } = await startEbike(runtime);
      const own = viewModel.drafts[0];
      await expect(
        runtime.apply(
          sessionId,
          {
            type: "SET_FIELD",
            fieldId: "supertype",
            value: { uid: own.uid, name: own.name, isDraft: true },
          },
          caller(),
        ),
      ).rejects.toThrow("before it is defined");
    });

    it("refuses a pre-fill that refers to a draft", async () => {
      const { runtime } = setup();
      await expect(
        runtime.init(
          "DNKPO",
          {
            "dnkpo-what": {
              supertype: { uid: "-5", name: "x", isDraft: true },
            },
          },
          caller(),
        ),
      ).rejects.toThrow("can't refer to a draft");
    });

    it("refuses a row with a column the field doesn't have", async () => {
      const { runtime } = setup();
      const { sessionId } = await startEbike(runtime);
      await runtime.apply(sessionId, { type: "NEXT" }, caller());
      await runtime.apply(sessionId, { type: "SKIP" }, caller());
      await expect(
        runtime.apply(
          sessionId,
          {
            type: "SET_FIELD",
            fieldId: "defining-aspects",
            value: [{ colour: null }],
          },
          caller(),
        ),
      ).rejects.toThrow('has no column "colour"');
    });
  });

  it("refuses to commit again after a commit that timed out", async () => {
    const { runtime } = setup();
    const { sessionId } = await startEbike(runtime);
    await toLastStep(runtime, sessionId);
    const pending = await runtime.apply(sessionId, { type: "SKIP" }, caller());
    const input = {
      previewKey: pending.preview!.key,
      collection: { uid: "1", name: "" },
    };
    await expect(
      runtime.commit(sessionId, input, caller(), async () => {
        throw new Error("Request timeout after 30000ms");
      }),
    ).rejects.toThrow("may have been written");
    await expect(
      runtime.commit(sessionId, input, caller(), async () => []),
    ).rejects.toThrow("may have been written");
  });

  it("never reads with an empty scope", async () => {
    const { runtime, graph } = setup();
    await startEbike(runtime, {
      actor: { userId: "7", kind: "user" },
      readContext: SCOPE,
    });
    for (const call of graph.executeGEL.mock.calls) {
      expect((call as any[])[2].visibleCollections.length).toBeGreaterThan(0);
    }
  });
  describe("rows and reopening a finished child (live check, 2026-09-30)", () => {
    /** e-bike at its parts step. */
    async function toParts(runtime: any) {
      const { sessionId } = await startEbike(runtime);
      await runtime.apply(sessionId, { type: "NEXT" }, caller());
      await runtime.apply(sessionId, { type: "SKIP" }, caller());
      await runtime.apply(sessionId, { type: "SKIP" }, caller());
      return sessionId;
    }

    /** A hub motor defined as a part, back at the parts step. */
    async function withHubMotor(runtime: any) {
      const sessionId = await toParts(runtime);
      await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-components",
          procedureId: "DNKPO",
          target: { column: "part" },
          name: "hub motor",
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "supertype",
          value: kg("1000000700", "electric motor"),
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "definition",
          value: "that turns the wheel",
        },
        caller(),
      );
      let vm = await runtime.get(sessionId, caller());
      while (vm.stack.length > 1) {
        vm = await runtime.apply(
          sessionId,
          { type: vm.currentStep.skippable ? "SKIP" : "NEXT" },
          caller(),
        );
      }
      const hub = vm.drafts.find((d: any) => d.name === "hub motor");
      return { sessionId, vm, hubUid: hub.uid as number };
    }

    const lastPayloadOf = (writer: any, name: string) =>
      [...writer.models].reverse().find((m: any) => m.name === name);

    it("drops a row left wholly empty on NEXT", async () => {
      const { runtime } = setup();
      const sessionId = await toParts(runtime);
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "defining-components",
          value: [{ part: null, "per-whole": null, "per-part": null }],
        },
        caller(),
      );
      const vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      expect(vm.currentStep.id).toBe("dnkpo-functions");
      await runtime.apply(sessionId, { type: "BACK" }, caller());
      const back = await runtime.get(sessionId, caller());
      expect(back.resolvedFields[0].currentValue).toEqual([]);
    });

    it("refuses NEXT on a row missing a required cell, naming the row", async () => {
      const { runtime } = setup();
      const sessionId = await toParts(runtime);
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "defining-components",
          value: [
            { part: BATTERY },
            { part: null, "per-whole": { min: 1, max: 1 } },
          ],
        },
        caller(),
      );
      const vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      expect(vm.currentStep.id).toBe("dnkpo-parts");
      expect(vm.validationIssues.map((i: any) => i.message)).toEqual([
        "Parts, row 2: Part is required",
      ]);
    });

    it("reopens a finished child with its values, even from the review, and keeps its place", async () => {
      const { runtime, writer } = setup();
      const { sessionId, hubUid } = await withHubMotor(runtime);
      await runtime.apply(sessionId, { type: "NEXT" }, caller()); // parts, kept
      await runtime.apply(sessionId, { type: "SKIP" }, caller()); // functions
      let vm = await runtime.apply(sessionId, { type: "NEXT" }, caller()); // roles
      expect(vm.status).toBe("pending-commit");

      vm = await runtime.apply(
        sessionId,
        { type: "EDIT_DRAFT", uid: hubUid },
        caller(),
      );
      expect(vm.status).toBe("in-progress");
      expect(vm.stack.map((f: any) => f.procedureId)).toEqual([
        "DNKPO",
        "DNKPO",
      ]);
      expect(vm.activeFrame.subjectName).toBe("hub motor");
      expect(
        vm.resolvedFields.find((f: any) => f.spec.id === "definition")
          ?.currentValue,
      ).toBe("that turns the wheel");

      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "definition",
          value: "that drives the hub",
        },
        caller(),
      );
      while (vm.stack.length > 1 || !vm.isTerminalStep) {
        vm = await runtime.apply(
          sessionId,
          { type: vm.currentStep.skippable ? "SKIP" : "NEXT" },
          caller(),
        );
        if (vm.stack.length === 1) break;
      }
      expect(vm.stack).toHaveLength(1);
      expect(vm.currentStep.id).toBe("dnkpo-roles");
      expect(vm.drafts.filter((d: any) => d.name === "hub motor")).toHaveLength(
        1,
      );
      expect(lastPayloadOf(writer, "hub motor").definitions).toEqual([
        "that drives the hub",
      ]);

      // Still in the e-bike's parts, and the session can be finished again.
      await runtime.apply(sessionId, { type: "BACK" }, caller());
      const parts = await runtime.apply(sessionId, { type: "BACK" }, caller());
      const rows = parts.resolvedFields[0].currentValue as RowValue[];
      expect((rows[0].part as EntityRef).uid).toBe(hubUid);
    });

    it("leaves the draft as it was when going back past its first step", async () => {
      const { runtime, writer } = setup();
      const { sessionId, hubUid } = await withHubMotor(runtime);
      await runtime.apply(
        sessionId,
        { type: "EDIT_DRAFT", uid: hubUid },
        caller(),
      );
      await runtime.apply(
        sessionId,
        { type: "SET_FIELD", fieldId: "definition", value: "changed my mind" },
        caller(),
      );
      const vm = await runtime.apply(sessionId, { type: "BACK" }, caller());
      expect(vm.stack).toHaveLength(1);
      expect(vm.currentStep.id).toBe("dnkpo-parts");
      expect(vm.drafts.find((d: any) => d.uid === hubUid)?.complete).toBe(true);
      expect(lastPayloadOf(writer, "hub motor").definitions).toEqual([
        "that turns the wheel",
      ]);
    });

    it("refuses to reopen the root, a draft already open, or one that doesn't exist", async () => {
      const { runtime } = setup();
      const { sessionId, vm, hubUid } = await withHubMotor(runtime);
      const root = vm.stack[0];
      const rootUid = vm.drafts.find((d: any) => d.name === "e-bike").uid;
      expect(root.procedureId).toBe("DNKPO");
      await expect(
        runtime.apply(
          sessionId,
          { type: "EDIT_DRAFT", uid: rootUid },
          caller(),
        ),
      ).rejects.toThrow("e-bike is already open");
      await expect(
        runtime.apply(sessionId, { type: "EDIT_DRAFT", uid: "-99" }, caller()),
      ).rejects.toThrow("No such draft");
      await runtime.apply(
        sessionId,
        { type: "EDIT_DRAFT", uid: hubUid },
        caller(),
      );
      await expect(
        runtime.apply(sessionId, { type: "EDIT_DRAFT", uid: hubUid }, caller()),
      ).rejects.toThrow("hub motor is already open");
    });
  });
  describe("why a child is being defined, and its parent as a pick (#1157)", () => {
    const involvedAs = (vm: any, label: string) =>
      vm.resolvedFields[0].spec.columns
        .find((c: any) => c.id === "relation")
        .options.find((o: any) => o.label === label).value;

    it("says what the parent's field states, and offers the parent with that as its reason", async () => {
      const { runtime } = setup();
      const { sessionId, viewModel } = await startEbike(runtime);
      const ebike = viewModel.drafts[0];
      await runtime.apply(sessionId, { type: "NEXT" }, caller());
      await runtime.apply(sessionId, { type: "SKIP" }, caller()); // names
      await runtime.apply(sessionId, { type: "SKIP" }, caller()); // aspects
      await runtime.apply(sessionId, { type: "SKIP" }, caller()); // parts
      let vm = await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "intended-functions",
          procedureId: "DNKO",
          name: "riding",
        },
        caller(),
      );
      const purpose =
        "e-bike is by definition intended to be suitable for a riding";
      expect(vm.activeFrame.purpose).toBe(purpose);
      expect(vm.stack[0].purpose).toBeUndefined();

      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "supertype",
          value: kg("193437", "activity"),
        },
        caller(),
      );
      await runtime.apply(
        sessionId,
        { type: "SET_FIELD", fieldId: "definition", value: "that moves you" },
        caller(),
      );
      vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      expect(vm.currentStep.id).toBe("dnko-involvements");
      const offered = vm.resolvedFields[0].columnCandidates.kind.find(
        (c: any) => c.uid === ebike.uid,
      );
      expect(offered).toMatchObject({ inProgress: true, isDraft: true });
      expect(offered.rationale).toContain(purpose);

      // Picking it states something else: every riding involves an e-bike.
      vm = await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "defining-involvements",
          value: [
            {
              relation: involvedAs(vm, "mechanism"),
              kind: { uid: ebike.uid, name: "e-bike", isDraft: true },
            },
          ],
        },
        caller(),
      );
      expect(vm.resolvedFields[0].currentValue[0].kind.uid).toBe(ebike.uid);

      // Back in the e-bike, the session finishes and previews both, each
      // referring to the other.
      while (vm.stack.length > 1) {
        vm = await runtime.apply(
          sessionId,
          { type: vm.currentStep.skippable ? "SKIP" : "NEXT" },
          caller(),
        );
      }
      await runtime.apply(sessionId, { type: "NEXT" }, caller()); // functions
      vm = await runtime.apply(sessionId, { type: "NEXT" }, caller()); // roles
      expect(vm.status).toBe("pending-commit");
      expect(vm.preview.errors).toEqual([]);
    });

    it("reads a row's cell, and falls back when it is empty", async () => {
      const { runtime } = setup();
      const { sessionId } = await runtime.init(
        "DNKO",
        {
          "dnko-what": {
            name: "riding",
            supertype: kg("193437", "activity"),
            definition: "that moves you",
          },
        },
        caller(),
      );
      let vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      await runtime.apply(
        sessionId,
        {
          type: "SET_FIELD",
          fieldId: "defining-involvements",
          value: [{ relation: involvedAs(vm, "performer") }],
        },
        caller(),
      );
      vm = await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-involvements",
          procedureId: "DNKPO",
          target: { row: 0, column: "kind" },
          name: "rider",
        },
        caller(),
      );
      expect(vm.activeFrame.purpose).toBe(
        "riding has by definition as possible performer a rider",
      );
      await runtime.apply(sessionId, { type: "BACK" }, caller());
      vm = await runtime.apply(
        sessionId,
        {
          type: "PUSH_CHILD",
          fieldId: "defining-involvements",
          procedureId: "DNKPO",
          target: { column: "kind" },
          name: "saddle",
        },
        caller(),
      );
      expect(vm.activeFrame.purpose).toBe(
        "riding by definition involves a saddle, in the way picked in its row",
      );
    });

    it("never offers the frame's own subject", async () => {
      const { runtime } = setup();
      const { sessionId, viewModel } = await startEbike(runtime);
      const vm = await runtime.apply(sessionId, { type: "NEXT" }, caller());
      const all = vm.resolvedFields.flatMap((f: any) => [
        ...f.candidates,
        ...Object.values(f.columnCandidates ?? {}).flat(),
      ]);
      expect(all.some((c: any) => c.uid === viewModel.drafts[0].uid)).toBe(
        false,
      );
    });
  });
});
