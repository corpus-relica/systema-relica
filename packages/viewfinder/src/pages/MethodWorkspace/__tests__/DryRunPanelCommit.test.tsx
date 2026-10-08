import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

// The Test and Commit requests, settled by hand
const dryRun = {
  mutate: jest.fn(),
  reset: jest.fn(),
  isSuccess: false,
  isPending: false,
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

/** Fill the target, run a successful Test, and press Commit. */
const testThenCommit = () => {
  dryRun.mutate.mockImplementation((_body, options) => {
    dryRun.isSuccess = true;
    options.onSuccess();
  });
  render(<DryRunPanel method={method} liveDsl={method.dsl} liveParams={[]} />);
  fireEvent.change(screen.getByLabelText("entityUid (target)"), {
    target: { value: "730044" },
  });
  fireEvent.click(screen.getByRole("button", { name: /test/i }));
  expect(commitButton()).toBeEnabled();
  fireEvent.click(commitButton());
};

// #1054: a failed commit wrote nothing, so Commit stays armed
describe("the Method Workspace's Commit button", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    dryRun.isSuccess = false;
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
