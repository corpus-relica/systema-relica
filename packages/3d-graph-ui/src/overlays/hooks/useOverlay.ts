import { useEffect, useMemo, useRef } from 'react';
import { useOverlayContext } from '../OverlayProvider';
import { OverlayDefinition, OverlayControls, OverlayLayer } from '../types';

/**
 * Hook for managing individual overlay instances.
 * Automatically handles overlay lifecycle and provides control methods.
 * 
 * @param definition - Overlay definition object
 * @returns Overlay controls object with methods to manipulate the overlay
 */
export const useOverlay = (definition: OverlayDefinition): OverlayControls => {
  const { addOverlay, removeOverlay, updateOverlay } = useOverlayContext();
  const overlayIdRef = useRef<string | null>(null);

  // Create overlay on mount and when definition changes
  useEffect(() => {
    // Remove existing overlay if it exists
    if (overlayIdRef.current) {
      removeOverlay(overlayIdRef.current);
    }
    
    // Add new overlay
    const id = addOverlay(definition);
    overlayIdRef.current = id;
    
    // Cleanup on unmount
    return () => {
      if (overlayIdRef.current) {
        removeOverlay(overlayIdRef.current);
        overlayIdRef.current = null;
      }
    };
  }, [
    definition.type,
    definition.content,
    definition.position,
    definition.zIndex,
    definition.visible,
    definition.interactive,
    definition.className,
    definition.style,
    addOverlay,
    removeOverlay
  ]);

  // Control methods that persist across re-renders
  const controls = useMemo<OverlayControls>(() => ({
    get id() {
      return overlayIdRef.current || '';
    },
    
    update: (updates: Partial<OverlayLayer>) => {
      if (overlayIdRef.current) {
        updateOverlay(overlayIdRef.current, updates);
      }
    },
    
    remove: () => {
      if (overlayIdRef.current) {
        removeOverlay(overlayIdRef.current);
        overlayIdRef.current = null;
      }
    },
    
    show: () => {
      if (overlayIdRef.current) {
        updateOverlay(overlayIdRef.current, { visible: true });
      }
    },
    
    hide: () => {
      if (overlayIdRef.current) {
        updateOverlay(overlayIdRef.current, { visible: false });
      }
    }
  }), [updateOverlay, removeOverlay]);

  return controls;
};

/**
 * Hook for managing multiple overlays with shared lifecycle.
 * Useful for overlay groups or batched operations.
 * 
 * @param definitions - Array of overlay definitions
 * @returns Array of overlay controls matching the input definitions
 */
export const useOverlays = (definitions: OverlayDefinition[]): OverlayControls[] => {
  const { addOverlay, removeOverlay, updateOverlay } = useOverlayContext();
  const overlayIdsRef = useRef<string[]>([]);

  // Create overlays on mount and when definitions change
  useEffect(() => {
    // Remove existing overlays
    overlayIdsRef.current.forEach(id => removeOverlay(id));
    overlayIdsRef.current = [];
    
    // Add new overlays
    const ids = definitions.map(definition => addOverlay(definition));
    overlayIdsRef.current = ids;
    
    // Cleanup on unmount
    return () => {
      overlayIdsRef.current.forEach(id => removeOverlay(id));
      overlayIdsRef.current = [];
    };
  }, [definitions, addOverlay, removeOverlay]);

  // Create controls for each overlay
  const controls = useMemo<OverlayControls[]>(() => 
    overlayIdsRef.current.map((id, index) => ({
      id,
      
      update: (updates: Partial<OverlayLayer>) => {
        updateOverlay(id, updates);
      },
      
      remove: () => {
        removeOverlay(id);
        overlayIdsRef.current = overlayIdsRef.current.filter((_, i) => i !== index);
      },
      
      show: () => {
        updateOverlay(id, { visible: true });
      },
      
      hide: () => {
        updateOverlay(id, { visible: false });
      }
    })), 
    [updateOverlay, removeOverlay]
  );

  return controls;
};

/**
 * Hook for conditional overlay management.
 * Only creates overlay when condition is true.
 * 
 * @param condition - Whether to show the overlay
 * @param definition - Overlay definition object
 * @returns Overlay controls or null if condition is false
 */
export const useConditionalOverlay = (
  condition: boolean, 
  definition: OverlayDefinition
): OverlayControls | null => {
  const { addOverlay, removeOverlay, updateOverlay } = useOverlayContext();
  const overlayIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (condition) {
      // Add overlay if condition is true and overlay doesn't exist
      if (!overlayIdRef.current) {
        const id = addOverlay(definition);
        overlayIdRef.current = id;
      }
    } else {
      // Remove overlay if condition is false and overlay exists
      if (overlayIdRef.current) {
        removeOverlay(overlayIdRef.current);
        overlayIdRef.current = null;
      }
    }
  }, [condition, definition, addOverlay, removeOverlay]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (overlayIdRef.current) {
        removeOverlay(overlayIdRef.current);
        overlayIdRef.current = null;
      }
    };
  }, [removeOverlay]);

  // Return controls only if overlay exists
  const controls = useMemo<OverlayControls | null>(() => {
    if (!overlayIdRef.current) return null;
    
    return {
      id: overlayIdRef.current,
      
      update: (updates: Partial<OverlayLayer>) => {
        if (overlayIdRef.current) {
          updateOverlay(overlayIdRef.current, updates);
        }
      },
      
      remove: () => {
        if (overlayIdRef.current) {
          removeOverlay(overlayIdRef.current);
          overlayIdRef.current = null;
        }
      },
      
      show: () => {
        if (overlayIdRef.current) {
          updateOverlay(overlayIdRef.current, { visible: true });
        }
      },
      
      hide: () => {
        if (overlayIdRef.current) {
          updateOverlay(overlayIdRef.current, { visible: false });
        }
      }
    };
  }, [updateOverlay, removeOverlay, overlayIdRef.current]);

  return controls;
};