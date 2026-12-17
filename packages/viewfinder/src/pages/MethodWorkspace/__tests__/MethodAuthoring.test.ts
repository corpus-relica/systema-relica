import type { MethodAuthorPreview } from "@relica/websocket-contracts";
import { bodyKey, nextStep, outcomeNote } from "../authoring";

// #1327: Save checks first, and writes only what passed the check.
describe("checked method authoring on the Methods page", () => {
  const passed: MethodAuthorPreview = {
    op: "define",
    name: "drives",
    mounts: [],
    reasons: [],
    warnings: [],
    key: "k",
  };
  const refused: MethodAuthorPreview = {
    ...passed,
    reasons: ["invoke: 'nowhere' isn't a mounted method"],
    key: undefined,
  };
  const body = bodyKey({ name: "drives", dsl: "return $self" });

  it("checks first, and again after any edit", () => {
    expect(nextStep(null, body)).toBe("check");
    expect(
      nextStep(
        { body, preview: passed },
        bodyKey({ name: "drives", dsl: "return $other" }),
      ),
    ).toBe("check");
  });

  it("offers the write only for a passed check of what is on screen", () => {
    expect(nextStep({ body, preview: passed }, body)).toBe("save");
    expect(nextStep({ body, preview: refused }, body)).toBe("refused");
  });

  it("says what a write did", () => {
    expect(
      outcomeNote({
        outcome: "written",
        op: "define",
        methodEntityUid: "1",
        name: "drives",
        warnings: [],
      }).severity,
    ).toBe("success");
    expect(
      outcomeNote({
        outcome: "refused",
        reason: "changed",
        message: "preview it again",
        reasons: [],
      }),
    ).toEqual({ severity: "error", text: "preview it again", reasons: [] });
    expect(
      outcomeNote({ outcome: "uncertain", message: "look first" }).severity,
    ).toBe("warning");
  });
});
