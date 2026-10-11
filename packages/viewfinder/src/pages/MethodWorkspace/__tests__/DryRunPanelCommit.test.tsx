import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

// The Test and Commit requests, settled by hand
const dryRun = {
  mutate: jest.fn(),
  reset: jest.fn(),
  isSuccess: false,
  isPending: false,
  data: undefined as any,
};
const commit = { mutate: jest.fn(), reset: jest.fn(), isPending: false };
jest.mock("../hooks", () => ({
  useDryRunMethod: () => dryRun,
  useInvokeMethod: () => commit,
}));
jest.mock("../MethodResultView", () => ({ MethodResultView: () => null }));

import { DryRunPanel } from "../DryRunPanel";

const method = {
  entityUid: 1000000900,
  name: "fx_method",
  dsl: "return $entityUid",
  params: [],
} as any;

const commitButton = () => screen.getByRole("button", { name: /commit/i });

/** Fill the target and run a successful Test answering `data`. */
const runTest = (data: any = { validation: { valid: true } }) => {
  dryRun.mutate.mockImplementation((_body, options) => {
    dryRun.isSuccess = true;
    dryRun.data = data;
    options.onSuccess();
  });
  render(<DryRunPanel method={method} liveDsl={method.dsl} liveParams={[]} />);
  fireEvent.change(screen.getByLabelText("entityUid (target)"), {
    target: { value: "730044" },
  });
  fireEvent.click(screen.getByRole("button", { name: /test/i }));
};

/** Run a successful Test, and press Commit. */
const testThenCommit = () => {
  runTest();
  expect(commitButton()).toBeEnabled();
  fireEvent.click(commitButton());
};

// #1054: a failed commit wrote nothing, so Commit stays armed;
// #1266: a Test whose verdict fails doesn't arm it
describe("the Method Workspace's Commit button", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    dryRun.isSuccess = false;
    dryRun.data = undefined;
  });

  // #1266: a real invoke is refused when Submit's check fails
  it("stays disabled when the Test's verdict fails", () => {
    runTest({ validation: { valid: false, validationErrors: [], checked: 1 } });

    expect(commitButton()).toBeDisabled();
  });

  it("is enabled by a Test that answers no verdict", () => {
    runTest({});

    expect(commitButton()).toBeEnabled();
  });

  it("stays enabled after a failed commit", () => {
    commit.mutate.mockImplementation((_body, options) =>
      options.onError?.(new Error("not found for deprecation")),
    );

    testThenCommit();

    expect(commit.mutate).toHaveBeenCalledTimes(1);
    expect(commitButton()).toBeEnabled();
  });

  it("disables itself after a successful commit", () => {
    commit.mutate.mockImplementation((_body, options) => options.onSuccess());

    testThenCommit();

    expect(commitButton()).toBeDisabled();
  });
});
