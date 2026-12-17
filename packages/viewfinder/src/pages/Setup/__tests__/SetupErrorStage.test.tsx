import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import SetupErrorStage from "../SetupErrorStage";

// The wizard's error state (#1382): it used to show a spinner and no way out.
describe("setup error stage", () => {
  const reason =
    "Setup didn't finish. Press Try again to load the library again and finish it.";

  it("says why setup stopped and offers Try again, with no spinner", () => {
    const onTryAgain = jest.fn();
    render(
      <SetupErrorStage error={reason} onTryAgain={onTryAgain} trying={false} />,
    );

    expect(screen.getByText(reason)).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onTryAgain).toHaveBeenCalledTimes(1);
  });

  it("can't be pressed twice while Try again is being sent", () => {
    render(<SetupErrorStage error={reason} onTryAgain={jest.fn()} trying />);

    expect(screen.getByRole("button", { name: "Starting..." })).toBeDisabled();
  });

  it("shows why Try again couldn't be sent", () => {
    render(
      <SetupErrorStage
        error={reason}
        requestError="Setup failed to start: Network Error"
        onTryAgain={jest.fn()}
        trying={false}
      />,
    );

    expect(
      screen.getByText("Setup failed to start: Network Error"),
    ).toBeInTheDocument();
  });

  it("still offers Try again when Prism gave no reason", () => {
    render(<SetupErrorStage onTryAgain={jest.fn()} trying={false} />);

    expect(screen.getByText("Setup hit an error.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });
});
