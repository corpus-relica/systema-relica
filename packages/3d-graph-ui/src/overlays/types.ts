import { ReactNode } from 'react';
import { Object3D, Vector3 as ThreeVector3, Vector2 as ThreeVector2 } from 'three';

/**
 * Position anchor types for overlay positioning
 */
export type PositionAnchor = 'screen' | 'world';

/**
 * Overlay layer types for different rendering contexts
 */
export type OverlayLayerType = 'html' | '3d' | 'webgl';

/**
 * 3D coordinates interface (compatible with Three.js Vector3)
 */
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

/**
 * 2D coordinates interface (compatible with Three.js Vector2) 
 */
export interface Vector2 {
  x: number;
  y: number;
}

/**
 * Overlay positioning configuration
 */
export interface OverlayPosition {
  /** Positioning anchor type */
  anchor: PositionAnchor;
  /** Base coordinates for positioning */
  coordinates: Vector2 | Vector3;
  /** Optional offset from base coordinates */
  offset?: Vector2 | Vector3;
}

/**
 * Core overlay layer interface
 */
export interface OverlayLayer {
  /** Unique identifier for the layer */
  id: string;
  /** Z-index for layer ordering (higher = on top) */
  zIndex: number;
  /** Layer type determines rendering method */
  type: OverlayLayerType;
  /** Layer visibility state */
  visible: boolean;
  /** Whether layer responds to user interaction */
  interactive: boolean;
  /** Layer content - React component for HTML, Object3D for 3D */
  content: ReactNode | Object3D;
  /** Optional positioning configuration */
  position?: OverlayPosition;
  /** Optional CSS class names for HTML layers */
  className?: string;
  /** Optional inline styles for HTML layers */
  style?: React.CSSProperties;
}

/**
 * Simplified overlay definition for creating layers
 */
export interface OverlayDefinition {
  /** Layer type determines rendering method */
  type: OverlayLayerType;
  /** Layer content */
  content: ReactNode | Object3D;
  /** Optional positioning configuration */
  position?: OverlayPosition;
  /** Optional z-index (auto-assigned if not provided) */
  zIndex?: number;
  /** Optional visibility (defaults to true) */
  visible?: boolean;
  /** Optional interactivity (defaults to true) */
  interactive?: boolean;
  /** Optional CSS class names for HTML layers */
  className?: string;
  /** Optional inline styles for HTML layers */
  style?: React.CSSProperties;
}

/**
 * Overlay controls interface returned by useOverlay hook
 */
export interface OverlayControls {
  /** Overlay layer ID */
  id: string;
  /** Update overlay properties */
  update: (updates: Partial<OverlayLayer>) => void;
  /** Remove overlay */
  remove: () => void;
  /** Show overlay */
  show: () => void;
  /** Hide overlay */
  hide: () => void;
}

/**
 * Overlay manager interface for layer lifecycle management
 */
export interface IOverlayManager {
  /** All managed overlay layers */
  readonly layers: Map<string, OverlayLayer>;
  
  /** Add a new overlay layer */
  addLayer: (layer: OverlayLayer) => string;
  
  /** Remove an overlay layer */
  removeLayer: (id: string) => void;
  
  /** Update an existing overlay layer */
  updateLayer: (id: string, updates: Partial<OverlayLayer>) => void;
  
  /** Set layer ordering by layer IDs */
  setLayerOrder: (layerIds: string[]) => void;
  
  /** Get layers filtered by type */
  getLayersByType: (type: OverlayLayerType) => OverlayLayer[];
  
  /** Get layers sorted by z-index */
  getLayersByZIndex: () => OverlayLayer[];
  
  /** Clear all layers */
  clearLayers: () => void;
  
  /** Get layer by ID */
  getLayer: (id: string) => OverlayLayer | undefined;
  
  /** Get HTML layers */
  getHtmlLayers: () => OverlayLayer[];
  
  /** Get 3D layers */
  get3DLayers: () => OverlayLayer[];
  
  /** Get WebGL layers */
  getWebGLLayers: () => OverlayLayer[];
  
  /** Get visible layers */
  getVisibleLayers: () => OverlayLayer[];
  
  /** Get interactive layers */
  getInteractiveLayers: () => OverlayLayer[];
  
  /** Event system */
  on: (event: string, callback: Function) => void;
  off: (event: string, callback: Function) => void;
  
  /** Performance metrics */
  getPerformanceMetrics: () => any;
}

/**
 * Overlay context interface for React integration
 */
export interface OverlayContextValue {
  /** Overlay manager instance */
  manager: IOverlayManager;
  
  /** Add overlay from definition */
  addOverlay: (definition: OverlayDefinition) => string;
  
  /** Remove overlay by ID */
  removeOverlay: (id: string) => void;
  
  /** Update overlay by ID */
  updateOverlay: (id: string, updates: Partial<OverlayLayer>) => void;
  
  /** Get all overlay layers */
  getLayers: () => OverlayLayer[];
  
  /** Get layers by type */
  getLayersByType: (type: OverlayLayerType) => OverlayLayer[];
}

/**
 * Performance metrics for overlay system
 */
export interface OverlayPerformanceMetrics {
  /** Number of active overlay layers */
  layerCount: number;
  
  /** Time taken for last layer operation (ms) */
  lastOperationTime: number;
  
  /** Memory usage estimation (bytes) */
  memoryUsage: number;
  
  /** Render frame time impact (ms) */
  renderImpact: number;
}

/**
 * Event types for overlay system
 */
export interface OverlayEvents {
  /** Layer added event */
  layerAdded: (layer: OverlayLayer) => void;
  
  /** Layer removed event */
  layerRemoved: (layerId: string) => void;
  
  /** Layer updated event */
  layerUpdated: (layerId: string, updates: Partial<OverlayLayer>) => void;
  
  /** Performance metrics updated */
  metricsUpdated: (metrics: OverlayPerformanceMetrics) => void;
}