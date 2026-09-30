import { describe, it, expect } from "@jest/globals";
import { DraftModelSession, draftUidsIn } from "../session/draft-model-session";

const draft = (model: DraftModelSession, name: string, frame = "f") =>
  model.create({
    name,
    category: "physical-object",
    procedureId: "DNKPO",
    payloadType: "kind-of-physical-object",
    createdByFrameId: frame,
  });

describe("DraftModelSession (#1163)", () => {
  it("allocates negative UIDs, never a real one", () => {
    const model = new DraftModelSession(DraftModelSession.empty());
    expect([draft(model, "a").uid, draft(model, "b").uid]).toEqual([-1, -2]);
  });

  it("lists completed drafts in the order they completed", () => {
    const model = new DraftModelSession(DraftModelSession.empty());
    const a = draft(model, "a");
    const b = draft(model, "b");
    model.complete(b.uid, { uid: b.uid } as any);
    model.complete(a.uid, { uid: a.uid, parts: [b.uid] } as any);
    expect(model.completed().map((d) => d.name)).toEqual(["b", "a"]);
  });

  it("puts a reopened draft after a child it came to use, and keeps its values", () => {
    const model = new DraftModelSession(DraftModelSession.empty());
    const a = draft(model, "a");
    const b = draft(model, "b");
    const values = { fieldValues: {}, skippedStepIds: ["s"] };
    model.complete(a.uid, { uid: a.uid } as any, values);
    // a is reopened and now uses b, which finishes after it.
    model.complete(b.uid, { uid: b.uid } as any);
    model.complete(a.uid, { uid: a.uid, parts: [b.uid] } as any, values);
    expect(model.completed().map((d) => d.name)).toEqual(["b", "a"]);
    expect(model.completed(new Set([a.uid])).map((d) => d.name)).toEqual(["b"]);
    expect(model.get(a.uid)?.frameValues).toEqual(values);
    expect(model.get(a.uid)?.frameValues).not.toBe(values);
  });

  it("prunes what nothing live refers to, keeping what a kept draft's payload refers to", () => {
    const model = new DraftModelSession(DraftModelSession.empty());
    const root = draft(model, "root");
    const part = draft(model, "part");
    const partOfPart = draft(model, "part of part");
    const orphan = draft(model, "orphan");
    model.complete(partOfPart.uid, { uid: partOfPart.uid } as any);
    model.complete(part.uid, {
      uid: part.uid,
      defining_components: [{ part: partOfPart.uid }],
    } as any);
    model.complete(orphan.uid, { uid: orphan.uid } as any);
    const dropped = model.prune([root.uid, part.uid]);
    expect(dropped).toEqual([orphan.uid]);
    expect(model.records.map((d) => d.name)).toEqual([
      "root",
      "part",
      "part of part",
    ]);
  });

  it("finds draft UIDs anywhere in a payload", () => {
    expect(draftUidsIn({ a: [1, -2], b: { c: -3, d: 4 } })).toEqual([-2, -3]);
  });
});
