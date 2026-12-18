import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import UserSetupForm from "../UserSetupForm";
import type { AdminUserData } from "../../../PortalClient";

const fill = (values: {
  username: string;
  email: string;
  password: string;
}) => {
  fireEvent.change(screen.getByLabelText("Username"), {
    target: { value: values.username },
  });
  fireEvent.change(screen.getByLabelText(/^Email/), {
    target: { value: values.email },
  });
  fireEvent.change(screen.getByLabelText(/^Password$/), {
    target: { value: values.password },
  });
  fireEvent.change(screen.getByLabelText(/^Confirm Password$/), {
    target: { value: values.password },
  });
};

const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: /Create Admin Account/ }));

const renderForm = () => {
  const onSubmit = jest.fn<Promise<void>, [AdminUserData]>(() =>
    Promise.resolve(),
  );
  render(<UserSetupForm onSubmit={onSubmit} />);
  return onSubmit;
};

describe("setup admin form", () => {
  it("labels the email field Email, not optional, and promises no recovery", () => {
    renderForm();

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.queryByText(/optional/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/recovery/i)).not.toBeInTheDocument();
  });

  it("refuses an empty email and does not submit", async () => {
    const onSubmit = renderForm();
    fill({ username: "admin", email: "", password: "longenough" });

    submit();

    expect(await screen.findByText("Email is required")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("still refuses a malformed email", async () => {
    const onSubmit = renderForm();
    fill({ username: "admin", email: "a@b", password: "longenough" });

    submit();

    expect(
      await screen.findByText("Please enter a valid email address"),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows the form's own format message for a value the browser would block", async () => {
    const onSubmit = renderForm();
    fill({ username: "admin", email: "abc", password: "longenough" });

    submit();

    expect(
      await screen.findByText("Please enter a valid email address"),
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits username, email and password when all are valid", async () => {
    const onSubmit = renderForm();
    fill({
      username: "admin",
      email: "admin@example.org",
      password: "longenough",
    });

    submit();

    const expected: AdminUserData = {
      username: "admin",
      email: "admin@example.org",
      password: "longenough",
    };
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expected));
  });
});
