import { useStore } from "react-admin";
import { useMemo } from "react";
import {
  SelectionState,
  PanelType,
  SelectionContext,
} from "../types/selection-state";

/**
 * Hook to manage selection state from react-admin stores
 * Determines the current selection mode and appropriate panel type
 */
export const useSelectionState = (): SelectionState => {
  // Get current selections from react-admin stores
  const [selectedNode] = useStore("selectedNode");
  const [selectedEdge] = useStore("selectedEdge");
  const [selectedNodes] = useStore("selectedNodes", []);
  const [selectedEdges] = useStore("selectedEdges", []);

  // Compute selection state
  const selectionState = useMemo((): SelectionState => {
    // Build arrays including single selections
    const allSelectedNodes = [
      ...(selectedNode ? [selectedNode] : []),
      ...selectedNodes,
    ].filter((uid, index, self) => self.indexOf(uid) === index); // Remove duplicates

    const allSelectedEdges = [
      ...(selectedEdge ? [selectedEdge] : []),
      ...selectedEdges,
    ].filter((uid, index, self) => self.indexOf(uid) === index); // Remove duplicates

    // Determine selection mode and panel type
    const nodeCount = allSelectedNodes.length;
    const edgeCount = allSelectedEdges.length;

    if (nodeCount === 0 && edgeCount === 0) {
      return {
        mode: "none",
        selectedNodes: [],
        selectedEdges: [],
        activePanel: PanelType.NONE,
      };
    }

    if (nodeCount === 1 && edgeCount === 0) {
      return {
        mode: "entity",
        selectedNodes: allSelectedNodes,
        selectedEdges: [],
        activePanel: PanelType.ENTITY,
      };
    }

    if (nodeCount === 0 && edgeCount === 1) {
      return {
        mode: "fact",
        selectedNodes: [],
        selectedEdges: allSelectedEdges,
        activePanel: PanelType.FACT,
      };
    }

    if (nodeCount > 1 && edgeCount === 0) {
      return {
        mode: "multi-entity",
        selectedNodes: allSelectedNodes,
        selectedEdges: [],
        activePanel: PanelType.MULTI_ENTITY,
      };
    }

    if (nodeCount === 0 && edgeCount > 1) {
      return {
        mode: "multi-fact",
        selectedNodes: [],
        selectedEdges: allSelectedEdges,
        activePanel: PanelType.MULTI_FACT,
      };
    }

    // Mixed selection
    if (nodeCount > 0 && edgeCount > 0) {
      return {
        mode: "mixed",
        selectedNodes: allSelectedNodes,
        selectedEdges: allSelectedEdges,
        activePanel: PanelType.MIXED,
      };
    }

    // Default to incompatible (shouldn't reach here)
    return {
      mode: "none",
      selectedNodes: allSelectedNodes,
      selectedEdges: allSelectedEdges,
      activePanel: PanelType.INCOMPATIBLE,
    };
  }, [selectedNode, selectedEdge, selectedNodes, selectedEdges]);

  return selectionState;
};

/**
 * Helper function to determine panel type from a selection context
 * Useful for testing and external routing logic
 */
export const determinePanelType = (context: SelectionContext): PanelType => {
  const nodes = [
    ...(context.selectedNode ? [context.selectedNode] : []),
    ...(context.selectedNodes || []),
  ].filter(Boolean);

  const edges = [
    ...(context.selectedEdge ? [context.selectedEdge] : []),
    ...(context.selectedEdges || []),
  ].filter(Boolean);

  const nodeCount = nodes.length;
  const edgeCount = edges.length;

  if (nodeCount === 0 && edgeCount === 0) return PanelType.NONE;
  if (nodeCount === 1 && edgeCount === 0) return PanelType.ENTITY;
  if (nodeCount === 0 && edgeCount === 1) return PanelType.FACT;
  if (nodeCount > 1 && edgeCount === 0) return PanelType.MULTI_ENTITY;
  if (nodeCount === 0 && edgeCount > 1) return PanelType.MULTI_FACT;
  if (nodeCount > 0 && edgeCount > 0) return PanelType.MIXED;

  return PanelType.INCOMPATIBLE;
};
