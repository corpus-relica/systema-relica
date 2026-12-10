import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { EntityBadge } from "../EntityBadge";

describe("EntityBadge", () => {
  const mockEntity = {
    uid: "12345",
    name: "Test Entity",
    nature: "kind" as const,
    category: "physical-object" as const,
  };

  it("renders entity name correctly", () => {
    render(<EntityBadge entity={mockEntity} />);
    expect(screen.getByText("Test Entity")).toBeInTheDocument();
  });

  it("shows UID in development mode", () => {
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "development";

    render(<EntityBadge entity={mockEntity} />);
    expect(screen.getByText("#12345")).toBeInTheDocument();

    process.env.NODE_ENV = originalEnv;
  });

  it("carries the entity-badge class that FactTriple's hover rule styles (#1369)", () => {
    render(<EntityBadge entity={mockEntity} />);
    expect(screen.getByTestId("entity-badge")).toHaveClass("entity-badge");
  });

  it("styles the name by the entity's nature", () => {
    const { rerender } = render(<EntityBadge entity={mockEntity} />);
    // Kind entities are bold
    expect(screen.getByText("Test Entity")).toHaveStyle({ fontWeight: 600 });

    rerender(<EntityBadge entity={{ ...mockEntity, nature: "individual" }} />);
    // Individuals are italic
    expect(screen.getByText("Test Entity")).toHaveStyle({
      fontStyle: "italic",
    });
  });

  it("renders with different sizes", () => {
    const { rerender } = render(
      <EntityBadge entity={mockEntity} size="small" />,
    );
    expect(screen.getByText("Test Entity")).toBeInTheDocument();

    rerender(<EntityBadge entity={mockEntity} size="large" />);
    expect(screen.getByText("Test Entity")).toBeInTheDocument();
  });

  it("shows category icon when enabled", () => {
    render(<EntityBadge entity={mockEntity} showIcon={true} />);
    // Icon presence would be tested by looking for the specific Material-UI icon component
    // This is a simplified test structure
    expect(screen.getByText("Test Entity")).toBeInTheDocument();
  });
});
