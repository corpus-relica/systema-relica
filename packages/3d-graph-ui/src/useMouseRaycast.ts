import { useState, useEffect, useRef } from "react";
import { useThree, useFrame } from "@react-three/fiber";
import * as THREE from "three";

/**
 * Callback function type for raycast intersection results
 */
export type RaycastCallback = (intersection: THREE.Intersection | null) => void;

/**
 * Configuration options for the raycast hook
 */
export interface RaycastOptions {
  /**
   * Root object to raycast against (recursive). When provided, only this
   * subtree is tested — scoping to the graph group excludes the starfield,
   * fog and any overlay objects. Falls back to the whole scene when absent.
   */
  root?: React.RefObject<THREE.Object3D>;
  /** Only check specific layers (default: all layers) */
  layers?: number[];
  /** Maximum distance for raycasting (default: Infinity) */
  maxDistance?: number;
}

/**
 * Custom hook for mouse raycasting in 3D scenes.
 *
 * #907 Task 3: the raycast only runs on frames where the mouse actually moved
 * (dirty flag) — previously it intersected the ENTIRE scene recursively on
 * every frame, mouse still or not. Note the deliberate consequence: hover
 * state updates on mouse movement, not while nodes drift under a stationary
 * cursor mid-simulation.
 *
 * #908 Task 2: intersections are returned raw — for InstancedMesh hits the
 * caller resolves uid via intersection.instanceId + the mesh's
 * userData.resolveUid(instanceId) mapping (see GraphRenderer's callback).
 *
 * @param callback Function to call with intersection results
 * @param options Scoping and configuration options
 */
const useMouseRaycast = (
  callback: RaycastCallback,
  options: RaycastOptions = {},
) => {
  const { camera, scene, gl, invalidate } = useThree();
  const [raycaster] = useState(() => new THREE.Raycaster());
  const mouse = useRef(new THREE.Vector2());
  const mouseDirty = useRef(false);

  const { maxDistance = Infinity, layers = [], root } = options;

  useEffect(() => {
    raycaster.far = maxDistance;
    if (layers.length > 0) {
      const layerMask = new THREE.Layers();
      layers.forEach((layer) => layerMask.enable(layer));
      raycaster.layers = layerMask;
    }
  }, [raycaster, maxDistance, layers]);

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      const rect = gl.domElement.getBoundingClientRect();
      mouse.current.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.current.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      mouseDirty.current = true;
      // demand-mode rendering (#907 Task 4): a hover change needs a frame
      invalidate();
    };

    window.addEventListener("mousemove", handleMouseMove);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
    };
  }, [gl.domElement, invalidate]);

  useFrame(() => {
    if (!mouseDirty.current) return;
    mouseDirty.current = false;

    const targets = root?.current ? root.current.children : scene.children;
    raycaster.setFromCamera(mouse.current, camera);
    const intersects = raycaster.intersectObjects(targets, true);

    callback(intersects.length > 0 ? intersects[0] : null);
  });
};

export default useMouseRaycast;
