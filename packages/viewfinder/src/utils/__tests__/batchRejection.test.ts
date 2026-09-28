import { describeBatchRejection, throwIfBatchRejected } from "../batchRejection";

// Archivist answers a rejected fact:submitBatch as data, so these turn that
// answer into an error the form can show (#1101).
describe("batch rejections", () => {
  it("gives one line per rejected fact", () => {
    expect(
      describeBatchRejection({
        message: "Batch validation failed: 2 of 3 facts failed validation",
        validationErrors: [
          {
            index: 0,
            lh_object_name: "noon",
            rel_type_name: "is classified as a",
            rh_object_uid: 550023,
            message: "rh object has no name",
          },
          {
            index: 2,
            lh_object_uid: 17,
            rel_type_uid: 1225,
            rh_object_name: "point in time",
            message: "lh object is not defined",
          },
        ],
      }),
    ).toBe(
      "Batch validation failed: 2 of 3 facts failed validation\n" +
        "fact 1 (noon / is classified as a / 550023): rh object has no name\n" +
        "fact 3 (17 / 1225 / point in time): lh object is not defined",
    );
  });

  it("uses Archivist's message when the validator itself failed", () => {
    expect(
      describeBatchRejection({
        message: "Batch validation failed: Validation error: timeout",
        validationErrors: [],
      }),
    ).toBe("Batch validation failed: Validation error: timeout");
  });

  it("throws only for a rejection", () => {
    expect(() => throwIfBatchRejected({ facts: [] })).not.toThrow();
    expect(() => throwIfBatchRejected(undefined)).not.toThrow();
    expect(() =>
      throwIfBatchRejected({ success: false, message: "no", validationErrors: [] }),
    ).toThrow("no");
  });
});
