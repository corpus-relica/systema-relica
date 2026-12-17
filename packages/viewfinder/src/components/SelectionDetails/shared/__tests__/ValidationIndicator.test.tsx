import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { ValidationIndicator } from "../ValidationIndicator";

describe("ValidationIndicator", () => {
  it("renders loading state correctly", () => {
    render(<ValidationIndicator status="loading" />);

    // CircularProgress should be present for loading state
    const progressElement = screen.getByRole("status");
    expect(progressElement).toBeInTheDocument();
    expect(progressElement).toHaveAttribute("aria-label", "Loading...");
  });

  it("renders success state with message", () => {
    render(
      <ValidationIndicator status="success" message="Operation completed" />,
    );

    expect(screen.getByText("Operation completed")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveAttribute("aria-label", "Success");
  });

  it("renders error state correctly", () => {
    render(
      <ValidationIndicator status="error" message="Something went wrong" />,
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveAttribute("aria-label", "Error");
  });

  it("renders warning state correctly", () => {
    render(
      <ValidationIndicator status="warning" message="Please check input" />,
    );

    expect(screen.getByText("Please check input")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveAttribute("aria-label", "Warning");
  });

  it("shows tooltip when provided", () => {
    render(
      <ValidationIndicator
        status="error"
        message="Error"
        tooltip="This is a detailed error message"
      />,
    );

    expect(screen.getByText("Error")).toBeInTheDocument();
    // Tooltip testing would require additional setup for Material-UI tooltip
  });

  it("renders without message", () => {
    render(<ValidationIndicator status="success" />);

    const statusElement = screen.getByRole("status");
    expect(statusElement).toBeInTheDocument();
    expect(statusElement).toHaveAttribute("aria-label", "Success");
  });
});
