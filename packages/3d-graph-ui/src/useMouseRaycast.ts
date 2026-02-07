import { useState, useEffect, useRef, useCallback } from "react";
import { useThree, useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * Callback function type for raycast intersection results
 */
export type RaycastCallback = (intersection: THREE.Intersection | null) => void;

/**
 * Performance options for the raycast hook
 */
export interface RaycastOptions {
  /** Enable throttling to improve performance (default: false) */
  throttle?: boolean;
  /** Throttle delay in milliseconds (default: 16ms ≈ 60fps) */
  throttleDelay?: number;
  /** Only check specific layers (default: all layers) */
  layers?: number[];
  /** Maximum distance for raycasting (default: Infinity) */
  maxDistance?: number;
}

/**
 * Custom hook for mouse raycasting in 3D scenes
 * 
 * @param callback Function to call with intersection results
 * @param options Performance and configuration options
 */
const useMouseRaycast = (
  callback: RaycastCallback, 
  options: RaycastOptions = {}
) => {
  const { camera, scene, gl } = useThree();
  const [raycaster] = useState(() => new THREE.Raycaster());
  const mouse = useRef(new THREE.Vector2());
  
  // Apply raycaster options
  const { maxDistance = Infinity, layers = [] } = options;
  
  useEffect(() => {
    raycaster.far = maxDistance;
    if (layers.length > 0) {
      const layerMask = new THREE.Layers();
      layers.forEach(layer => layerMask.enable(layer));
      raycaster.layers = layerMask;
    }
  }, [raycaster, maxDistance, layers]);

  // Throttled callback for performance
  const throttledCallback = useCallback(() => {
    if (options.throttle) {
      return throttle(callback, options.throttleDelay || 16);
    }
    return callback;
  }, [callback, options.throttle, options.throttleDelay]);

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      const rect = gl.domElement.getBoundingClientRect();
      mouse.current.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.current.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };

    window.addEventListener("mousemove", handleMouseMove);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
    };
  }, [gl.domElement]);

  useFrame(() => {
    raycaster.setFromCamera(mouse.current, camera);
    const intersects = raycaster.intersectObjects(scene.children, true);

    const actualCallback = throttledCallback();
    if (intersects.length > 0) {
      actualCallback(intersects[0]); // Call the callback with the closest intersected object
    } else {
      actualCallback(null); // No intersections
    }
  });
};

/**
 * Throttle utility function to limit callback execution frequency
 * 
 * @param func Function to throttle
 * @param delay Delay in milliseconds
 * @returns Throttled function
 */
function throttle<T extends (...args: never[]) => unknown>(
  func: T, 
  delay: number
): T {
  let lastExecution = 0;
  
  return ((...args: Parameters<T>) => {
    const now = Date.now();
    if (now - lastExecution >= delay) {
      lastExecution = now;
      return func(...args);
    }
  }) as T;
}

export default useMouseRaycast;
