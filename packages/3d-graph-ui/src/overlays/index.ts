// Core overlay system exports
export * from './types';
export { OverlayManager } from './OverlayManager';
export { OverlayProvider, useOverlayContext } from './OverlayProvider';
export { OverlayRenderer } from './OverlayRenderer';
export { Overlay3DRenderer } from './Overlay3DRenderer';

// Hooks
export { 
  useOverlay, 
  useOverlays, 
  useConditionalOverlay 
} from './hooks/useOverlay';
export { 
  useOverlayPerformance, 
  useIntegratedPerformanceMonitor 
} from './hooks/useOverlayPerformance';
export { 
  useGraphOverlays, 
  useAdvancedGraphOverlays 
} from './hooks/useGraphOverlays';

// Utilities
export * from './utils/positioning';
export * from './utils/styles';
export * from './utils/three-integration';
export * from './utils/performance-baseline';

// 3D Components
export * from './components/Overlay3D';

// Examples (for development and documentation)
export * from './examples';

// Re-export commonly used types for convenience
export type {
  OverlayLayer,
  OverlayDefinition,
  OverlayPosition,
  OverlayControls,
  OverlayLayerType,
  PositionAnchor
} from './types';