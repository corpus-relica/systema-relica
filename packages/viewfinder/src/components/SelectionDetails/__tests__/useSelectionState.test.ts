// Test for useSelectionState hook and panel routing logic

import { determinePanelType, selectedUids } from "../hooks/useSelectionState";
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

// #33: react-admin keeps the selection in localStorage, so a session from
// before UIDs were text can hand back numbers. They are dropped, never
// converted; a # number UID is a UID like any other.
describe("selectedUids (#33)", () => {
  it("keeps text UIDs, # numbers included, once each", () => {
    expect(selectedUids("#34E-1", ["730044", "#34E-1"], null)).toEqual([
      "#34E-1",
      "730044",
    ]);
  });

  it("drops a stored number and anything else that isn't a UID", () => {
    expect(selectedUids(730044, [1146, "1146"], undefined, "", "007")).toEqual([
      "1146",
    ]);
  });

  it("opens the entity panel for a # number", () => {
    expect(determinePanelType({ selectedNode: "#34E-1" })).toBe(
      PanelType.ENTITY,
    );
  });

  it("opens nothing for a stored number", () => {
    expect(determinePanelType({ selectedNode: 730044 as never })).toBe(
      PanelType.NONE,
    );
  });
});
