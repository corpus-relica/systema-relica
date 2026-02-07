import React, { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { Object3D } from 'three';
import { useOverlayContext } from './OverlayProvider';
import { OverlayLayer } from './types';
import { 
  setOverlayMetadata,
  clearOverlayMetadata,
  calculateWorldPosition 
} from './utils/three-integration';

/**
 * 3D overlay renderer component that must be used inside Canvas.
 * Handles rendering of 3D overlays directly in the Three.js scene.
 */
export const Overlay3DRenderer: React.FC = () => {
  const { manager } = useOverlayContext();
  const { scene } = useThree();

  // Get 3D layers only
  const threeDLayers = manager.get3DLayers();
  const webglLayers = manager.getWebGLLayers();

  return (
    <>
      {/* Render 3D overlays directly in the scene */}
      {threeDLayers.map(layer => (
        <ThreeDLayerRenderer 
          key={layer.id} 
          layer={layer} 
          scene={scene} 
        />
      ))}
      
      {/* TODO: WebGL layers will be implemented in future iterations */}
      {webglLayers.length > 0 && (
        <WebGLLayerRenderer layers={webglLayers} />
      )}
    </>
  );
};

/**
 * Individual 3D layer renderer
 */
interface ThreeDLayerRendererProps {
  layer: OverlayLayer;
  scene: any; // Three.js scene
}

const ThreeDLayerRenderer: React.FC<ThreeDLayerRendererProps> = ({ 
  layer, 
  scene 
}) => {
  // Handle 3D object lifecycle
  useEffect(() => {
    if (!layer.visible || layer.type !== '3d' || !layer.content) return;

    const object3D = layer.content as Object3D;
    
    // Set overlay metadata
    setOverlayMetadata(object3D, layer);

    // Calculate and apply position
    if (layer.position) {
      const coords = layer.position.coordinates as any;
      const offset = layer.position.offset as any;
      const coordsWithZ = { x: coords.x, y: coords.y, z: coords.z || 0 };
      const offsetWithZ = offset ? { x: offset.x, y: offset.y, z: offset.z || 0 } : undefined;
      const position = calculateWorldPosition(coordsWithZ, offsetWithZ);
      object3D.position.set(position.x, position.y, position.z);
    }

    // Apply visibility and other properties
    object3D.visible = layer.visible;

    // Add to scene
    scene.add(object3D);

    // Cleanup function
    return () => {
      scene.remove(object3D);
      clearOverlayMetadata(object3D);
    };
  }, [layer, scene]);

  // Update object properties when layer changes
  useEffect(() => {
    if (!layer.visible || layer.type !== '3d' || !layer.content) return;

    const object3D = layer.content as Object3D;
    
    // Update visibility
    object3D.visible = layer.visible;
    
    // Update position if changed
    if (layer.position) {
      const coords = layer.position.coordinates as any;
      const offset = layer.position.offset as any;
      const coordsWithZ = { x: coords.x, y: coords.y, z: coords.z || 0 };
      const offsetWithZ = offset ? { x: offset.x, y: offset.y, z: offset.z || 0 } : undefined;
      const position = calculateWorldPosition(coordsWithZ, offsetWithZ);
      object3D.position.set(position.x, position.y, position.z);
    }
  }, [layer.visible, layer.position, layer.content]);

  return null; // This component manages Three.js objects directly
};

/**
 * Placeholder for WebGL layer renderer
 */
interface WebGLLayerRendererProps {
  layers: OverlayLayer[];
}

const WebGLLayerRenderer: React.FC<WebGLLayerRendererProps> = ({ layers }) => {
  // TODO: Implement WebGL overlay rendering
  console.warn('WebGL overlay rendering not yet implemented. Layers:', layers.length);
  return null;
};

export default Overlay3DRenderer;