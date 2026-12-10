/* eslint-env jest */
import { act, renderHook } from "@testing-library/react";
import { ClarityActions } from "@relica/websocket-contracts";
import { mapFormToModel, useClarity2Modelling } from "../useClarity2Modelling";
import {
  PREVIEW_DEBOUNCE_MS,
  factCheckNote,
  modelKey,
  rejectionsOf,
  submitGate,
  validationNote,
  validationWarningNote,
  detailsOf,
  existingPeriodPoints,
  isNewUid,
} from "../modellingPreview";
import { kindOfAspectInitialValues } from "../../pages/Modelling/payloads/kindOfAspect";
import { portalWs } from "../../socket";

jest.mock("../../socket", () => ({ portalWs: { sendRequest: jest.fn() } }));

// #1105: previews arrive in order, and Submit writes exactly what is on screen.

const send = portalWs.sendRequest as jest.Mock;

interface Deferred {
  resolve: (value: any) => void;
  reject: (error: Error) => void;
}

/** Each sendRequest waits until the test answers it, in any order. */
function deferredRequests() {
  const calls: Array<Deferred & { action: string; payload: any }> = [];
  send.mockImplementation(
    (action: string, payload: any) =>
      new Promise((resolve, reject) =>
        calls.push({ action, payload, resolve, reject }),
      ),
  );
  return calls;
}

const values = (date: string) => ({
  date,
  collection: { uid: "500", name: "Test Facts" },
});
const factsFor = (date: string) => [
  { lh_object_uid: Number(date.replace(/-/g, "")), rel_type_uid: "1225" },
];
const previewOf = (date: string, factCheck?: any) => ({
  success: true,
  data: { preview: { facts: factsFor(date), factCheck } },
});

const settle = async () => {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
};
const debounce = async () => {
  await act(async () => {
    jest.advanceTimersByTime(PREVIEW_DEBOUNCE_MS);
  });
};

describe("modelling preview helpers", () => {
  it("keys a model the same whatever its key order", () => {
    expect(modelKey({ a: 1, b: { c: 2, d: [3] } })).toBe(
      modelKey({ b: { d: [3], c: 2 }, a: 1 }),
    );
    expect(modelKey({ a: 1 })).not.toBe(modelKey({ a: 2 }));
  });

  it("indexes Archivist's rejections by fact, only for a check that ran", () => {
    const error = { index: 2, message: "name mismatch" };
    expect(
      rejectionsOf({
        status: "checked",
        valid: false,
        validationErrors: [error],
      }).get(2),
    ).toBe(error);
    expect(
      rejectionsOf({ status: "unavailable", validationErrors: [error] }).size,
    ).toBe(0);
  });

  it("opens the gate only for a current, accepted preview", () => {
    const staged = { seq: 1, key: "k", facts: [{}] };
    expect(submitGate({ currentKey: "k", pending: false, staged }).ok).toBe(
      true,
    );
    for (const state of [
      { currentKey: "k", pending: true, staged },
      { currentKey: "other", pending: false, staged },
      { currentKey: null, pending: false, staged },
      { currentKey: "k", pending: false, staged: null },
      { currentKey: "k", pending: false, staged: { ...staged, facts: [] } },
      { currentKey: "k", pending: false, staged, isSubmitting: true },
    ]) {
      expect(submitGate(state).ok).toBe(false);
    }
  });

  it("keeps the gate shut on any rejection, open when the check couldn't run", () => {
    const gate = (factCheck: any) =>
      submitGate({
        currentKey: "k",
        pending: false,
        staged: { seq: 1, key: "k", facts: [{}], factCheck },
      });

    expect(
      gate({
        status: "checked",
        valid: false,
        validationErrors: [{ index: 0, message: "no" }],
      }),
    ).toEqual({ ok: false, reason: "Archivist rejects 1 of these facts" });
    expect(
      gate({
        status: "checked",
        valid: false,
        message: "Validation error: boom",
        validationErrors: [],
      }).ok,
    ).toBe(false);
    expect(gate({ status: "unavailable", validationErrors: [] }).ok).toBe(true);
  });

  it("keeps the gate shut while Clarity2 lists things to fix (#1110)", () => {
    const gate = (validation: any) =>
      submitGate({
        currentKey: "k",
        pending: false,
        staged: { seq: 1, key: "k", facts: [{}], validation },
      });

    expect(
      gate({ valid: false, errors: ["Pick a supertype.", "Give it a name."] }),
    ).toEqual({ ok: false, reason: "The form has 2 things to fix" });
    expect(gate({ valid: false, errors: ["Pick a supertype."] })).toEqual({
      ok: false,
      reason: "The form has 1 thing to fix",
    });
    expect(gate({ valid: true, errors: [] }).ok).toBe(true);
    expect(gate(undefined).ok).toBe(true);
  });
});

describe("a preview row's details (#1110)", () => {
  it("lists only the fields the fact fills in, beyond its triple", () => {
    expect(
      detailsOf({
        lh_object_uid: "1000006814",
        lh_object_name: "Roof",
        rel_type_uid: "5519",
        rh_object_uid: "1",
        partial_definition: "",
        full_definition: undefined,
        lh_cardinalities: "1,1",
        rh_cardinalities: "0,1",
        collection_name: "benson's Facts",
        author: null,
      }),
    ).toEqual([
      ["Left-hand cardinality", "1,1"],
      ["Right-hand cardinality", "0,1"],
      ["Collection", "benson's Facts"],
    ]);
  });

  it("gives both definitions of a specialization", () => {
    expect(
      detailsOf({
        partial_definition: "of which its colour is red",
        full_definition: "is a car of which its colour is red",
      }),
    ).toEqual([
      ["Definition", "of which its colour is red"],
      ["Full definition", "is a car of which its colour is red"],
    ]);
  });
});

describe("the note on Clarity2's check (#1110)", () => {
  it("lists what to fix, and says nothing when the model passes", () => {
    expect(validationNote(undefined)).toBeNull();
    expect(validationNote({ valid: true, errors: [] })).toBeNull();
    expect(
      validationNote({
        valid: false,
        errors: ["Pick a supertype.", "The kind needs a name."],
      }),
    ).toEqual({
      severity: "error",
      text: "Before submitting:\n• Pick a supertype.\n• The kind needs a name.",
    });
  });
});

describe("the note on what Clarity2 only suggests (#1113)", () => {
  it("lists the warnings, whether or not the model passes", () => {
    expect(validationWarningNote(undefined)).toBeNull();
    expect(
      validationWarningNote({ valid: true, errors: [], warnings: [] }),
    ).toBeNull();
    expect(
      validationWarningNote({
        valid: true,
        errors: [],
        warnings: ['No "Reads as" phrase.'],
      }),
    ).toEqual({
      severity: "warning",
      text: 'Not required, but:\n• No "Reads as" phrase.',
    });
    expect(
      validationWarningNote({
        valid: false,
        errors: ["Pick a supertype."],
        warnings: ["No inverse."],
      })?.text,
    ).toBe("Not required, but:\n• No inverse.");
  });
});

describe("the note on Archivist's check", () => {
  it("says nothing when Archivist accepts, or nothing was checked", () => {
    expect(
      factCheckNote({ status: "checked", valid: true, validationErrors: [] }),
    ).toBeNull();
    expect(factCheckNote(undefined)).toBeNull();
  });

  it("gives each rejected fact with its reason, and the reason when none is per fact", () => {
    expect(
      factCheckNote({
        status: "checked",
        valid: false,
        validationErrors: [
          {
            index: 0,
            lh_object_name: "fdasfdas",
            rel_type_name: "is classified as a",
            rh_object_name: "length (typo)",
            message: 'rh_object_uid 552563: got "length (typo)"',
          },
          {
            index: 2,
            lh_object_uid: "1",
            rel_type_uid: "1727",
            rh_object_uid: "7",
            message: "b",
          },
        ],
      }),
    ).toEqual({
      severity: "error",
      text:
        "Archivist rejects 2 of these facts (marked in red):\n" +
        'fact 1 (fdasfdas / is classified as a / length (typo)): rh_object_uid 552563: got "length (typo)"\n' +
        "fact 3 (1 / 1727 / 7): b",
    });
    expect(
      factCheckNote({
        status: "checked",
        valid: false,
        message: "Batch validation failed: Validation error: boom",
        validationErrors: [],
      }),
    ).toEqual({
      severity: "error",
      text: "Archivist rejects these facts: Batch validation failed: Validation error: boom",
    });
  });

  it("says when the check couldn't run, without blocking", () => {
    expect(
      factCheckNote({ status: "unavailable", validationErrors: [] }),
    ).toMatchObject({ severity: "info" });
  });
});

describe("what a preview reuses (#1126)", () => {
  const fact = (lh: number, rel: string, rh: string, rhName = "") => ({
    lh_object_uid: String(lh),
    rel_type_uid: rel,
    rh_object_uid: rh,
    rh_object_name: rhName,
  });

  it("takes UIDs 1–99 as new and any other as existing", () => {
    expect(["1", "99", "5"].map(isNewUid)).toEqual([true, true, true]);
    // A number is never a UID (#33), not even a temporary one.
    expect([1, 99].map(isNewUid)).toEqual([false, false]);
    expect([0, "100", "1000006386", null].map(isNewUid)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it("finds the existing points a new period begins and ends at", () => {
    const facts = [
      fact(1, "1225", "2064"),
      fact(1, "1384", "1000006386", "1783900128217·1000000023"),
      fact(2, "1225", "550023"),
      fact(1, "1281", "2"),
    ];

    expect(existingPeriodPoints(facts)).toEqual({
      start: { uid: "1000006386", name: "1783900128217·1000000023" },
      end: null,
    });
  });

  it("ignores an existing period's facts and finds nothing in an empty preview", () => {
    expect(
      existingPeriodPoints([fact(1000000500, "1384", "1000006386")]),
    ).toEqual({
      start: null,
      end: null,
    });
    expect(existingPeriodPoints([])).toEqual({ start: null, end: null });
  });
});

describe("useClarity2Modelling", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    send.mockReset();
  });
  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it("debounces typing into one preview of the latest values", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    act(() => {
      result.current.generatePreview(values("2026-09"));
      result.current.generatePreview(values("2026-09-2"));
      result.current.generatePreview(values("2026-09-28"));
    });
    expect(calls).toHaveLength(0);
    expect(result.current.canSubmit(values("2026-09-28")).ok).toBe(false);

    await debounce();
    expect(calls).toHaveLength(1);
    expect(calls[0].action).toBe(ClarityActions.PREVIEW_MODEL);
    expect(calls[0].payload.model.date).toBe("2026-09-28");
  });

  it("drops a late answer to an older request", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    act(() => {
      result.current.generatePreview(values("2026-09-27"));
    });
    await debounce();
    act(() => {
      result.current.generatePreview(values("2026-09-28"));
    });
    await debounce();
    expect(calls).toHaveLength(2);

    calls[1].resolve(previewOf("2026-09-28"));
    await settle();
    calls[0].resolve(previewOf("2026-09-27"));
    await settle();

    expect(result.current.previewFacts).toEqual(factsFor("2026-09-28"));
    expect(result.current.canSubmit(values("2026-09-28")).ok).toBe(true);
    expect(result.current.isPreviewPending).toBe(false);
  });

  it("ignores a late failure of an older request", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    act(() => {
      result.current.generatePreview(values("2026-09-27"));
    });
    await debounce();
    act(() => {
      result.current.generatePreview(values("2026-09-28"));
    });
    await debounce();
    calls[1].resolve(previewOf("2026-09-28"));
    await settle();
    calls[0].reject(new Error("old request failed"));
    await settle();

    expect(result.current.previewError).toBeNull();
    expect(result.current.previewFacts).toEqual(factsFor("2026-09-28"));
  });

  it("clears the staged preview when the latest preview fails", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    act(() => {
      result.current.generatePreview(values("2026-09-27"));
    });
    await debounce();
    calls[0].resolve(previewOf("2026-09-27"));
    await settle();
    act(() => {
      result.current.generatePreview(values("2026-09-28"));
    });
    await debounce();
    calls[1].reject(new Error("Model validation failed"));
    await settle();

    expect(result.current.previewError).toBe("Model validation failed");
    expect(result.current.previewFacts).toEqual([]);
    expect(result.current.canSubmit(values("2026-09-27")).ok).toBe(false);
  });

  it("refuses to submit a preview of other values, and writes the staged facts otherwise", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    act(() => {
      result.current.generatePreview(values("2026-09-28"));
    });
    await debounce();
    calls[0].resolve(previewOf("2026-09-28"));
    await settle();

    // An edit the preview hasn't caught up with.
    expect(result.current.canSubmit(values("2026-09-29")).ok).toBe(false);
    await act(async () => {
      await expect(
        result.current.submitModel(values("2026-09-29")),
      ).rejects.toThrow("Waiting for the preview");
    });
    expect(calls).toHaveLength(1);

    let persisted: Promise<any>;
    act(() => {
      persisted = result.current.submitModel(values("2026-09-28"));
    });
    // #1261: the payload goes, and the server checks it again.
    expect(calls[1].action).toBe(ClarityActions.SUBMIT_MODEL);
    expect(calls[1].payload).toEqual({
      model: mapFormToModel(values("2026-09-28"), "date"),
    });
    calls[1].resolve({
      success: true,
      data: { success: true, outcome: "written", factIds: [1] },
    });
    await act(async () => {
      await expect(persisted).resolves.toMatchObject({ factIds: [1] });
    });
    expect(result.current.previewFacts).toEqual([]);
  });

  it("sends the staged preview's key with Submit (#1261)", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    act(() => {
      result.current.generatePreview(values("2026-09-28"));
    });
    await debounce();
    calls[0].resolve({
      success: true,
      data: { preview: { facts: factsFor("2026-09-28"), key: "k1" } },
    });
    await settle();

    let submitted: Promise<any>;
    act(() => {
      submitted = result.current.submitModel(values("2026-09-28"));
    });
    expect(calls[1].payload.previewKey).toBe("k1");
    calls[1].resolve({
      success: true,
      data: {
        success: false,
        outcome: "refused",
        message:
          "Nothing was written:\nWhat this would write changed since you reviewed it: preview it again",
        reasons: [],
      },
    });
    await act(async () => {
      await expect(submitted).rejects.toThrow("changed since you reviewed it");
    });
    expect(result.current.submitError).toContain("Nothing was written");
    // A refusal keeps the preview: the person can fix the form.
    expect(result.current.previewFacts).toEqual(factsFor("2026-09-28"));
  });

  it("shuts Submit after an uncertain write, so it can't be written twice (#1261)", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    act(() => {
      result.current.generatePreview(values("2026-09-28"));
    });
    await debounce();
    calls[0].resolve(previewOf("2026-09-28"));
    await settle();

    let submitted: Promise<any>;
    act(() => {
      submitted = result.current.submitModel(values("2026-09-28"));
    });
    calls[1].resolve({
      success: true,
      data: { success: false, outcome: "uncertain", message: "may have" },
    });
    await act(async () => {
      await expect(submitted).rejects.toThrow("may have");
    });
    expect(result.current.canSubmit(values("2026-09-28")).ok).toBe(false);
  });

  it("marks Archivist's rejections and keeps Submit shut", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    act(() => {
      result.current.generatePreview(values("2026-09-28"));
    });
    await debounce();
    calls[0].resolve(
      previewOf("2026-09-28", {
        status: "checked",
        valid: false,
        validationErrors: [{ index: 0, message: "name mismatch" }],
      }),
    );
    await settle();

    expect(result.current.rejections.get(0)?.message).toBe("name mismatch");
    expect(result.current.canSubmit(values("2026-09-28"))).toEqual({
      ok: false,
      reason: "Archivist rejects 1 of these facts",
    });
    await act(async () => {
      await expect(
        result.current.submitModel(values("2026-09-28")),
      ).rejects.toThrow("Archivist rejects");
    });
    expect(calls).toHaveLength(1);
  });

  it("keeps Submit shut on Clarity2's verdict, for a form with a shared payload (#1110)", async () => {
    const calls = deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("kind-of-aspect"));
    const hue = {
      ...kindOfAspectInitialValues({ uid: "500", name: "mine" }),
      name: "hue",
    };
    const verdict = { valid: false, errors: ["Give the definition."] };

    act(() => {
      result.current.generatePreview(hue);
    });
    await debounce();
    calls[0].resolve({
      success: true,
      data: {
        preview: { facts: [{ rel_type_uid: "1146" }], validation: verdict },
      },
    });
    await settle();

    expect(result.current.validation).toEqual(verdict);
    expect(result.current.canSubmit(hue)).toEqual({
      ok: false,
      reason: "The form has 1 thing to fix",
    });
  });

  it("resolves a superseded call with no facts", async () => {
    deferredRequests();
    const { result } = renderHook(() => useClarity2Modelling("date"));

    let first: Promise<any[]>;
    act(() => {
      first = result.current.generatePreview(values("2026-09-27"));
      result.current.generatePreview(values("2026-09-28"));
    });
    await expect(first!).resolves.toEqual([]);
  });
});
