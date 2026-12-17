import { describe, it, expect } from "@jest/globals";

import { factsKey, refusalOf } from "../submit-gate";

// #1261: one gate for single-form submit and session commit.
describe("submit gate", () => {
  const facts = [
    { lh_object_uid: "1", rel_type_uid: "1981", rh_object_uid: "1" },
  ];

  it("refuses on the payload's own errors first", () => {
    expect(
      refusalOf({
        errors: ["Pick the kind of name."],
        facts: [],
        factCheck: { status: "checked", valid: false },
      }),
    ).toEqual({ kind: "invalid", reasons: ["Pick the kind of name."] });
  });

  it("refuses when there is nothing to write", () => {
    expect(refusalOf({ errors: [], facts: [] })).toEqual({
      kind: "empty",
      reasons: ["There is nothing to write"],
    });
  });

  it("refuses with Archivist's per-fact reasons when its dry run rejects", () => {
    const refusal = refusalOf({
      errors: [],
      facts,
      factCheck: {
        status: "checked",
        valid: false,
        message: "Batch validation failed: 1 of 1 facts failed validation",
        validationErrors: [
          {
            index: 0,
            lh_object_uid: "1",
            lh_object_name: "Golf",
            rel_type_uid: "1981",
            rel_type_name: "is a synonym of",
            rh_object_uid: "1",
            rh_object_name: "Golf",
            field: "lh",
            expected: "",
            actual: "",
            message: "no such thing",
          } as any,
        ],
      },
    });
    expect(refusal).toEqual({
      kind: "rejected",
      reasons: [
        "Batch validation failed: 1 of 1 facts failed validation",
        "fact 1 (Golf / is a synonym of / Golf): no such thing",
      ],
    });
  });

  it.each([
    ["passed", { status: "checked" as const, valid: true }],
    ["couldn't run", { status: "unavailable" as const }],
    ["is missing", undefined],
  ])("lets it through when the dry run %s", (_, factCheck) => {
    expect(refusalOf({ errors: [], facts, factCheck })).toBeNull();
  });
});

describe("facts key", () => {
  it("ignores key order and undefined fields", () => {
    expect(factsKey([{ a: 1, b: "x", c: undefined }])).toBe(
      factsKey([{ b: "x", a: 1 }]),
    );
  });

  it("changes when a fact does (e.g. a renamed thing)", () => {
    expect(factsKey([{ lh_object_name: "Golf" }])).not.toBe(
      factsKey([{ lh_object_name: "Golf GTI" }]),
    );
  });
});
