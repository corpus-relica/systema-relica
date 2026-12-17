import { describe, it, expect } from "@jest/globals";
import {
  ClarityActions,
  SUBMIT_UNCERTAIN_MESSAGE,
  type SubmitModelRequest,
  type SubmitModelResult,
} from "../clarity";

// #1261: one payload previewed, checked and written on the server.
describe("Clarity submit contract", () => {
  it("is modelling/submit, with the preview's body and an optional key", () => {
    const request: SubmitModelRequest = {
      model: { modelType: "name", relation: 1981 },
      previewKey: "abc",
    };
    expect(ClarityActions.SUBMIT_MODEL).toBe("modelling/submit");
    expect(request.previewKey).toBe("abc");
  });

  it("answers each outcome as data", () => {
    const outcomes: SubmitModelResult[] = [
      {
        success: true,
        outcome: "written",
        preview: { modelType: "name", facts: [], key: "k" },
        facts: [],
        factIds: ["2000000001"],
      },
      {
        success: false,
        outcome: "refused",
        message: "Nothing was written",
        reasons: ["Pick the kind of name."],
      },
      {
        success: false,
        outcome: "uncertain",
        message: SUBMIT_UNCERTAIN_MESSAGE,
      },
    ];
    expect(outcomes.map((o) => o.outcome)).toEqual([
      "written",
      "refused",
      "uncertain",
    ]);
  });
});
