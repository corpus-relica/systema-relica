import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { resetSystemState } from "../../PortalClient";
import DebugPanel from "../DebugPanel";

jest.mock("../../PortalClient", () => ({ resetSystemState: jest.fn() }));

const reset = resetSystemState as jest.MockedFunction<typeof resetSystemState>;

beforeEach(() => {
  jest.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  reset.mockResolvedValue({ success: false, error: "Invalid debug secret" });
});

async function openResetDialog() {
  const user = userEvent.setup();
  render(<DebugPanel />);
  await user.click(screen.getByRole("button", { name: /Full System Reset/ }));
  return user;
}

function storedText(): string {
  const entries: string[] = [];
  for (const storage of [localStorage, sessionStorage]) {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i) ?? "";
      entries.push(key, storage.getItem(key) ?? "");
    }
  }
  return entries.join("\n") + "\n" + document.cookie;
}

describe("DebugPanel", () => {
  it("asks for the secret and passes what was typed to the reset", async () => {
    const user = await openResetDialog();
    const resetButton = screen.getByRole("button", {
      name: /RESET EVERYTHING/,
    });
    expect(resetButton).toBeDisabled();

    const field = screen.getByLabelText(/Debug secret/);
    expect(field).toHaveAttribute("type", "password");
    await user.type(field, "typed-secret");
    expect(resetButton).toBeEnabled();
    await user.click(resetButton);

    await waitFor(() => expect(reset).toHaveBeenCalledWith("typed-secret"));
    expect(
      await screen.findByText(/Reset failed: Invalid debug secret/),
    ).toBeInTheDocument();
  });

  it("stores the typed secret nowhere in the browser", async () => {
    const user = await openResetDialog();
    await user.type(screen.getByLabelText(/Debug secret/), "typed-secret");
    expect(storedText()).not.toContain("typed-secret");

    await user.click(screen.getByRole("button", { name: /RESET EVERYTHING/ }));
    await waitFor(() => expect(reset).toHaveBeenCalled());
    expect(storedText()).not.toContain("typed-secret");
    expect(screen.getByLabelText(/Debug secret/)).toHaveValue("");
  });

  it("forgets the typed secret when the dialog is cancelled", async () => {
    const user = await openResetDialog();
    await user.type(screen.getByLabelText(/Debug secret/), "typed-secret");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: /Full System Reset/ }));
    expect(await screen.findByLabelText(/Debug secret/)).toHaveValue("");
    expect(reset).not.toHaveBeenCalled();
  });
});
