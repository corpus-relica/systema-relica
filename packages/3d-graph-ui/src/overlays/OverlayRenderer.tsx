import React, { useRef, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Object3D } from 'three';
import { useOverlayContext } from './OverlayProvider';
import { OverlayLayer } from './types';
import { 
  calculateScreenPosition, 
  getCanvasElement, 
  isPositionInBounds,
  clampPositionToBounds 
} from './utils/positioning';
import { 
  injectOverlayStyles, 
  OVERLAY_CSS_CLASSES,
  generateIsolationCSS,
  createStyleSheet 
} from './utils/styles';
import { 
  setOverlayMetadata,
  clearOverlayMetadata,
  calculateWorldPosition 
} from './utils/three-integration';

/**
 * Properties for OverlayRenderer component
 */
interface OverlayRendererProps {
  /** Optional CSS class name for the HTML overlay container */
  className?: string;
  /** Optional inline styles for the HTML overlay container */
  style?: React.CSSProperties;
}

/**
 * Multi-layer overlay renderer component.
 * Handles rendering of HTML, 3D, and WebGL overlays with proper layering.
 * Uses React portals for HTML content and Three.js scene integration for 3D content.
 */
export const OverlayRenderer: React.FC<OverlayRendererProps> = ({ 
  className = '',
  style = {} 
}) => {
  const { manager } = useOverlayContext();
  
  const htmlContainerRef = useRef<HTMLDivElement | null>(null);
  
  // Subscribe to manager changes to trigger re-renders using the actual manager instance
  const [, forceUpdate] = useState({});
  useEffect(() => {
    const handleChange = () => {
      forceUpdate({});
    };
    
    // Access the actual manager instance methods
    if (manager && typeof (manager as any).addChangeListener === 'function') {
      (manager as any).addChangeListener(handleChange);
      
      return () => {
        (manager as any).removeChangeListener(handleChange);
      };
    }
  }, [manager]);

  // Inject overlay system styles on first render
  useEffect(() => {
    injectOverlayStyles();
  }, []);

  // Create HTML overlay container on mount
  useEffect(() => {
    // Create the HTML overlay container element
    const container = document.createElement('div');
    container.className = `${OVERLAY_CSS_CLASSES.container} ${className}`;
    
    // Apply custom styles
    Object.entries(style).forEach(([key, value]) => {
      const cssKey = key.replace(/[A-Z]/g, match => `-${match.toLowerCase()}`);
      container.style.setProperty(cssKey, value as string);
    });
    
    // Find the Canvas element and append overlay container
    const canvas = getCanvasElement();
    if (canvas && canvas.parentElement) {
      canvas.parentElement.appendChild(container);
      htmlContainerRef.current = container;
    }

    // Cleanup on unmount
    return () => {
      if (container && container.parentElement) {
        container.parentElement.removeChild(container);
      }
      htmlContainerRef.current = null;
    };
  }, []); // Only run on mount/unmount, don't recreate container

  // Get HTML layers reactively using context method that triggers re-renders
  const htmlLayers = manager.getHtmlLayers();
  
  return (
    <>
      {/* Render HTML overlays via portals */}
      {htmlContainerRef.current && htmlLayers.map(layer => (
        <HTMLLayerRenderer 
          key={layer.id} 
          layer={layer} 
          container={htmlContainerRef.current!}
        />
      ))}
    </>
  );
};

/**
 * HTML layer renderer using React portals
 */
interface HTMLLayerRendererProps {
  layer: OverlayLayer;
  container: HTMLDivElement;
}

const HTMLLayerRenderer: React.FC<HTMLLayerRendererProps> = ({ 
  layer, 
  container
}) => {
  const [overlayElement, setOverlayElement] = useState<HTMLDivElement | null>(null);
  const isolationStyleRef = useRef<HTMLStyleElement | null>(null);

  // Create overlay wrapper element and isolation styles
  useEffect(() => {
    const element = document.createElement('div');
    const baseClasses = [
      OVERLAY_CSS_CLASSES.layer,
      `overlay-layer-${layer.id}`,
      layer.interactive ? OVERLAY_CSS_CLASSES.interactive : OVERLAY_CSS_CLASSES.nonInteractive,
      layer.position?.anchor === 'screen' ? OVERLAY_CSS_CLASSES.screenSpace : OVERLAY_CSS_CLASSES.worldSpace,
      layer.className || ''
    ].filter(Boolean).join(' ');
    
    element.className = baseClasses;
    element.style.zIndex = layer.zIndex.toString();
    element.style.display = layer.visible ? 'block' : 'none';
    
    // Apply custom styles
    if (layer.style) {
      Object.entries(layer.style).forEach(([key, value]) => {
        const cssKey = key.replace(/[A-Z]/g, match => `-${match.toLowerCase()}`);
        element.style.setProperty(cssKey, value as string);
      });
    }
    
    container.appendChild(element);
    setOverlayElement(element); // Set state to trigger re-render with element

    // Create and inject isolation styles
    const isolationCSS = generateIsolationCSS(layer.id);
    const isolationStyle = createStyleSheet(isolationCSS, `overlay-isolation-${layer.id}`);
    document.head.appendChild(isolationStyle);
    isolationStyleRef.current = isolationStyle;

    return () => {
      if (element && element.parentElement) {
        element.parentElement.removeChild(element);
      }
      if (isolationStyle && isolationStyle.parentElement) {
        isolationStyle.parentElement.removeChild(isolationStyle);
      }
      setOverlayElement(null);
      isolationStyleRef.current = null;
    };
  }, [layer.id, container]);

  // Update element properties when layer changes
  useEffect(() => {
    if (overlayElement) {
      overlayElement.style.zIndex = layer.zIndex.toString();
      overlayElement.style.pointerEvents = layer.interactive ? 'auto' : 'none';
      overlayElement.style.display = layer.visible ? 'block' : 'none';
      overlayElement.className = `overlay-layer overlay-layer-${layer.id} ${layer.className || ''}`;
      
      if (layer.style) {
        Object.entries(layer.style).forEach(([key, value]) => {
          const cssKey = key.replace(/[A-Z]/g, match => `-${match.toLowerCase()}`);
          overlayElement.style.setProperty(cssKey, value as string);
        });
      }
    }
  }, [overlayElement, layer.zIndex, layer.interactive, layer.visible, layer.className, layer.style, layer.id]);

  // Handle positioning for HTML overlays
  useEffect(() => {
    if (overlayElement && layer.position) {
      if (layer.position.anchor === 'screen') {
        // For screen-space positioning, use coordinates directly
        const coords = layer.position.coordinates;
        const offset = layer.position.offset || { x: 0, y: 0 };
        
        const leftPos = coords.x + offset.x;
        const topPos = coords.y + offset.y;
        
        overlayElement.style.left = `${leftPos}px`;
        overlayElement.style.top = `${topPos}px`;
        overlayElement.style.opacity = '1';
        overlayElement.style.transform = 'none';
        overlayElement.style.position = 'absolute';
      } else {
        // For world-space positioning without camera, use a fallback
        // TODO: This should be handled by 3D overlays instead
        overlayElement.style.left = '50%';
        overlayElement.style.top = '50%';
        overlayElement.style.transform = 'translate(-50%, -50%)';
      }
    }
  }, [overlayElement, layer.position]);

  // Render content via portal if element exists
  if (!overlayElement) {
    return null;
  }
  
  if (typeof layer.content !== 'object' || !React.isValidElement(layer.content)) {
    return null;
  }

  return createPortal(layer.content, overlayElement);
};

/**
 * 3D layer renderer for Three.js objects
 */
interface ThreeDLayerRendererProps {
  layer: OverlayLayer;
  scene: Object3D;
}

const ThreeDLayerRenderer: React.FC<ThreeDLayerRendererProps> = ({ 
  layer, 
  scene 
}) => {
  const objectRef = useRef<Object3D | null>(null);

  // Add/remove 3D object from scene
  useEffect(() => {
    if (layer.content instanceof Object3D) {
      const object = layer.content;
      objectRef.current = object;
      
      // Set overlay metadata
      setOverlayMetadata(object, layer);
      object.visible = layer.visible;
      
      // Handle positioning
      if (layer.position && layer.position.anchor === 'world') {
        const coords = layer.position.coordinates as any;
        const offset = layer.position.offset as any;
        const worldPosition = calculateWorldPosition(
          { x: coords.x, y: coords.y, z: coords.z || 0 },
          offset ? { x: offset.x || 0, y: offset.y || 0, z: offset.z || 0 } : { x: 0, y: 0, z: 0 }
        );
        object.position.copy(worldPosition);
      }
      
      scene.add(object);
      
      return () => {
        scene.remove(object);
        clearOverlayMetadata(object);
        objectRef.current = null;
      };
    }
  }, [layer.content, scene]);

  // Update object properties when layer changes
  useEffect(() => {
    if (objectRef.current) {
      const object = objectRef.current;
      
      // Update overlay metadata
      setOverlayMetadata(object, layer);
      object.visible = layer.visible;
      
      // Update positioning
      if (layer.position && layer.position.anchor === 'world') {
        const coords = layer.position.coordinates as any;
        const offset = layer.position.offset as any;
        const worldPosition = calculateWorldPosition(
          { x: coords.x, y: coords.y, z: coords.z || 0 },
          offset ? { x: offset.x || 0, y: offset.y || 0, z: offset.z || 0 } : { x: 0, y: 0, z: 0 }
        );
        object.position.copy(worldPosition);
      }
    }
  }, [layer.visible, layer.zIndex, layer.interactive, layer.position]);

  return null; // No JSX needed for 3D objects
};

/**
 * WebGL layer renderer (placeholder for future implementation)
 */
interface WebGLLayerRendererProps {
  layers: OverlayLayer[];
}

const WebGLLayerRenderer: React.FC<WebGLLayerRendererProps> = ({ layers }) => {
  // TODO: Implement WebGL overlay rendering
  // This would involve custom WebGL contexts and shader management
  
  useEffect(() => {
    if (layers.length > 0) {
      console.warn('WebGL overlay layers detected but not yet implemented:', layers.length);
    }
  }, [layers.length]);
  
  return null;
};