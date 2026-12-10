// Selection state management types for panel routing
import type { Uid } from "@relica/types";

export enum PanelType {
  NONE = "none", // No selection
  ENTITY = "entity", // Single node
  FACT = "fact", // Single edge
  MULTI_ENTITY = "multi-entity", // Multiple nodes
  MULTI_FACT = "multi-fact", // Multiple edges
  MIXED = "mixed", // Mixed selection - show minimal list
  INCOMPATIBLE = "incompatible", // Null panel for incompatible selections
}

export interface SelectionState {
  mode: "none" | "entity" | "fact" | "multi-entity" | "multi-fact" | "mixed";
  selectedNodes: Uid[];
  selectedEdges: Uid[];
  activePanel: PanelType;
}

// Helper type to determine panel type from selection
export interface SelectionContext {
  selectedNode?: Uid | null;
  selectedEdge?: Uid | null;
  selectedNodes?: Uid[];
  selectedEdges?: Uid[];
}

// Panel routing configuration
export interface PanelRoute {
  type: PanelType;
  component: React.ComponentType<any>;
  shouldRender: (context: SelectionContext) => boolean;
}
