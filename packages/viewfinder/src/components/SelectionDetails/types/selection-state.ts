// Selection state management types for panel routing

export enum PanelType {
  NONE = 'none',                   // No selection
  ENTITY = 'entity',               // Single node
  FACT = 'fact',                   // Single edge  
  MULTI_ENTITY = 'multi-entity',   // Multiple nodes
  MULTI_FACT = 'multi-fact',       // Multiple edges
  MIXED = 'mixed',                 // Mixed selection - show minimal list
  INCOMPATIBLE = 'incompatible'   // Null panel for incompatible selections
}

export interface SelectionState {
  mode: 'none' | 'entity' | 'fact' | 'multi-entity' | 'multi-fact' | 'mixed';
  selectedNodes: number[];
  selectedEdges: number[];
  activePanel: PanelType;
}

// Helper type to determine panel type from selection
export interface SelectionContext {
  selectedNode?: number | null;
  selectedEdge?: number | null;
  selectedNodes?: number[];
  selectedEdges?: number[];
}

// Panel routing configuration
export interface PanelRoute {
  type: PanelType;
  component: React.ComponentType<any>;
  shouldRender: (context: SelectionContext) => boolean;
}