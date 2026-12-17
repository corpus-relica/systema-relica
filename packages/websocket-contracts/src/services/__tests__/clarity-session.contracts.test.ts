import { describe, it, expect } from "@jest/globals";
import { ClarityActions, SessionActions } from "../clarity";
import type {
  ClientSessionEvent,
  SessionCommitForward,
  SessionInitRequest,
  SessionPrefill,
  SetFieldEvent,
  PushChildEvent,
} from "../clarity/session-events";
import type {
  FieldValueData,
  StepViewModel,
  StepSpec,
  FrameSummary,
} from "@relica/types";

describe("Modelling session contracts (#1157)", () => {
  it("uses the same action strings in SessionActions and ClarityActions", () => {
    expect(ClarityActions.SESSION_INIT).toBe(SessionActions.INIT);
    expect(ClarityActions.SESSION_EVENT).toBe(SessionActions.EVENT);
    expect(ClarityActions.SESSION_STATE).toBe(SessionActions.STATE);
    expect(ClarityActions.SESSION_GET).toBe(SessionActions.GET);
    expect(ClarityActions.SESSION_LIST).toBe(SessionActions.LIST);
    expect(ClarityActions.SESSION_LIST_PROCEDURES).toBe(
      SessionActions.LIST_PROCEDURES,
    );
    expect(ClarityActions.SESSION_COMMIT).toBe(SessionActions.COMMIT);
    expect(ClarityActions.SESSION_ABORT).toBe(SessionActions.ABORT);
    expect(ClarityActions.SESSION_SUGGEST).toBe(SessionActions.SUGGEST);
    expect(ClarityActions.SESSION_SUGGESTIONS).toBe(SessionActions.SUGGESTIONS);
  });

  it("keeps every action in the modelling/ domain", () => {
    for (const action of Object.values(SessionActions)) {
      expect(action.startsWith("modelling/session-")).toBe(true);
    }
  });

  it("takes a field value of any shape the spec allows", () => {
    const values: FieldValueData[] = [
      { uid: "1", name: "pump", isDraft: false },
      "e-bike",
      null,
      [{ uid: "-1", name: "hub motor", isDraft: true }],
      ["ebike"],
      [
        {
          part: { uid: "2", name: "wheel", isDraft: false },
          perWhole: { min: 2, max: 2 },
        },
      ],
    ];
    const events: SetFieldEvent[] = values.map((value) => ({
      type: "SET_FIELD",
      fieldId: "f",
      value,
    }));
    expect(events).toHaveLength(6);
  });

  it("pushes a child into a row cell", () => {
    const push: PushChildEvent = {
      type: "PUSH_CHILD",
      fieldId: "defining-components",
      procedureId: "DNKPO",
      target: { column: "part" },
      name: "hub motor",
    };
    const event: ClientSessionEvent = push;
    expect(event.type).toBe("PUSH_CHILD");
  });

  it("pre-fills by step and field", () => {
    const prefill: SessionPrefill = {
      "dnkpo-base": { name: "e-bike" },
      "dnkpo-components": { "defining-components": [] },
    };
    const init: SessionInitRequest = { procedureId: "DNKPO", prefill };
    expect(Object.keys(init.prefill ?? {})).toHaveLength(2);
  });

  it("commits the preview the person was shown, with the caller Portal described", () => {
    const forward: SessionCommitForward = {
      sessionId: "s",
      previewKey: "k",
      collectionUid: "1000000000",
      actor: { userId: "7", kind: "user" },
      readContext: { visibleCollections: ["1000000000"] },
      callerScope: {
        visibleCollections: ["1000000000"],
        writableCollections: ["1000000000"],
        isAdmin: false,
      },
      author: "marc",
    };
    expect(forward.previewKey).toBe("k");
  });

  it("describes a whole step in the view model", () => {
    const step: StepSpec = {
      id: "dnkpo-base",
      label: "What it is",
      description: "Name the new kind and place it under a supertype",
      fields: [
        {
          id: "supertype",
          label: "Supertype",
          required: true,
          sources: [
            { kind: "search", search: { type: "constraint", uid: "730044" } },
          ],
          payloadPath: "supertypes.0",
        },
      ],
    };
    const frame: FrameSummary = {
      frameId: "f1",
      procedureId: "DNKPO",
      currentStepId: "dnkpo-base",
      label: "Define Kind of Physical Object",
    };
    const vm: StepViewModel = {
      sessionId: "s",
      stack: [frame],
      activeFrame: frame,
      currentStep: step,
      stepNumber: 1,
      stepCount: 6,
      resolvedFields: [],
      isTerminalStep: false,
      isFirstStepOfRoot: true,
      drafts: [],
      validationIssues: [],
      status: "in-progress",
      updatedAt: new Date(0).toISOString(),
    };
    expect(vm.currentStep.fields[0].payloadPath).toBe("supertypes.0");
  });
});
