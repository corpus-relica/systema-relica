import React, { createContext, useContext, ReactNode, useMemo, useState, useEffect } from 'react';
import { OverlayManager } from './OverlayManager';
import { 
  OverlayContextValue, 
  OverlayDefinition, 
  OverlayLayer, 
  OverlayLayerType 
} from './types';

/**
 * React context for overlay management
 */
const OverlayContext = createContext<OverlayContextValue | null>(null);

/**
 * Properties for OverlayProvider component
 */
interface OverlayProviderProps {
  children: ReactNode;
  /** Optional custom overlay manager instance */
  manager?: OverlayManager;
}

/**
 * Provider component for overlay system context.
 * Creates and manages the overlay manager instance and provides
 * context methods for overlay manipulation.
 */
export const OverlayProvider: React.FC<OverlayProviderProps> = ({ 
  children, 
  manager: customManager 
}) => {
  
  // Create or use provided overlay manager
  const overlayManager = useMemo(() => {
    const manager = customManager || new OverlayManager();
    return manager;
  }, [customManager]);

  // React state to trigger re-renders when overlay manager changes
  const [, forceUpdate] = useState({});
  
  // Set up change listener for overlay manager
  useEffect(() => {
    const handleChange = () => {
      forceUpdate({});
    };
    
    overlayManager.addChangeListener(handleChange);
    
    return () => {
      overlayManager.removeChangeListener(handleChange);
    };
  }, [overlayManager]);

  // Context value with overlay management methods
  const contextValue = useMemo<OverlayContextValue>(() => ({
    manager: overlayManager,
    
    addOverlay: (definition: OverlayDefinition): string => {
      // Convert definition to complete layer
      const layer: OverlayLayer = {
        id: '', // Will be auto-generated
        type: definition.type,
        content: definition.content,
        position: definition.position,
        zIndex: definition.zIndex || 0, // Will be auto-assigned if 0
        visible: definition.visible ?? true,
        interactive: definition.interactive ?? true,
        className: definition.className,
        style: definition.style
      };
      
      const id = overlayManager.addLayer(layer);
      return id;
    },
    
    removeOverlay: (id: string): void => {
      overlayManager.removeLayer(id);
    },
    
    updateOverlay: (id: string, updates: Partial<OverlayLayer>): void => {
      overlayManager.updateLayer(id, updates);
    },
    
    getLayers: (): OverlayLayer[] => {
      return Array.from(overlayManager.layers.values());
    },
    
    getLayersByType: (type: OverlayLayerType): OverlayLayer[] => {
      return overlayManager.getLayersByType(type);
    }
  }), [overlayManager]);
  
  return (
    <OverlayContext.Provider value={contextValue}>
      {children}
    </OverlayContext.Provider>
  );
};

/**
 * Hook to access overlay context.
 * Must be used within an OverlayProvider.
 */
export const useOverlayContext = (): OverlayContextValue => {
  const context = useContext(OverlayContext);
  if (!context) {
    throw new Error('useOverlayContext must be used within an OverlayProvider');
  }
  return context;
};