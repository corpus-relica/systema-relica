// Test for useSelectionState hook and panel routing logic

import { determinePanelType } from "../hooks/useSelectionState";
import { PanelType } from "../types/selection-state";

describe("Panel routing logic", () => {
  it("should determine NONE panel for no selection", () => {
    expect(determinePanelType({})).toBe(PanelType.NONE);
  });

  it("should determine ENTITY panel for single node selection", () => {
    expect(determinePanelType({ selectedNode: "123" })).toBe(PanelType.ENTITY);
  });

  it("should determine FACT panel for single edge selection", () => {
    expect(determinePanelType({ selectedEdge: "456" })).toBe(PanelType.FACT);
  });

  it("should determine MULTI_ENTITY panel for multiple nodes", () => {
    expect(determinePanelType({ selectedNodes: ["123", "456"] })).toBe(
      PanelType.MULTI_ENTITY,
    );
  });

  it("should determine MULTI_FACT panel for multiple edges", () => {
    expect(determinePanelType({ selectedEdges: ["789", "101112"] })).toBe(
      PanelType.MULTI_FACT,
    );
  });

  it("should determine MIXED panel for mixed selection", () => {
    expect(
      determinePanelType({
        selectedNode: "123",
        selectedEdge: "456",
      }),
    ).toBe(PanelType.MIXED);
  });

  it("should handle combined single and array selections correctly", () => {
    expect(
      determinePanelType({
        selectedNode: "123",
        selectedNodes: ["456", "789"],
      }),
    ).toBe(PanelType.MULTI_ENTITY);
  });
});
