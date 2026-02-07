import { Object3D, Vector3, Vector2, Raycaster, Camera, Scene } from 'three';
import { OverlayLayer, Vector3 as OverlayVector3 } from '../types';

/**
 * Utilities for React Three Fiber integration with overlay system
 */

/**
 * Check if a 3D object is part of an overlay layer
 * @param object - Three.js object to check
 * @returns True if object is an overlay, false otherwise
 */
export const isOverlayObject = (object: Object3D): boolean => {
  return object.userData?.overlayType === '3d';
};

/**
 * Get the overlay ID from a 3D object
 * @param object - Three.js object
 * @returns Overlay ID if found, null otherwise
 */
export const getOverlayId = (object: Object3D): string | null => {
  return object.userData?.overlayId || null;
};

/**
 * Set overlay metadata on a 3D object
 * @param object - Three.js object
 * @param layer - Overlay layer data
 */
export const setOverlayMetadata = (object: Object3D, layer: OverlayLayer): void => {
  object.userData = {
    ...object.userData,
    overlayId: layer.id,
    overlayType: '3d',
    zIndex: layer.zIndex,
    interactive: layer.interactive,
    overlayLayer: layer
  };
};

/**
 * Remove overlay metadata from a 3D object
 * @param object - Three.js object
 */
export const clearOverlayMetadata = (object: Object3D): void => {
  if (object.userData) {
    delete object.userData.overlayId;
    delete object.userData.overlayType;
    delete object.userData.zIndex;
    delete object.userData.interactive;
    delete object.userData.overlayLayer;
  }
};

/**
 * Sort objects by overlay z-index for proper rendering order
 * @param objects - Array of 3D objects
 * @returns Sorted array by z-index (lowest to highest)
 */
export const sortObjectsByZIndex = (objects: Object3D[]): Object3D[] => {
  return objects.sort((a, b) => {
    const aZIndex = a.userData?.zIndex || 0;
    const bZIndex = b.userData?.zIndex || 0;
    return aZIndex - bZIndex;
  });
};

/**
 * Find all overlay objects in a scene
 * @param scene - Three.js scene
 * @returns Array of overlay objects
 */
export const findOverlayObjects = (scene: Scene): Object3D[] => {
  const overlayObjects: Object3D[] = [];
  
  scene.traverse((object) => {
    if (isOverlayObject(object)) {
      overlayObjects.push(object);
    }
  });
  
  return overlayObjects;
};

/**
 * Calculate world position with offset
 * @param basePosition - Base world position
 * @param offset - Position offset
 * @returns Final world position
 */
export const calculateWorldPosition = (
  basePosition: OverlayVector3,
  offset?: OverlayVector3
): Vector3 => {
  const offsetVector = offset || { x: 0, y: 0, z: 0 };
  return new Vector3(
    basePosition.x + offsetVector.x,
    basePosition.y + offsetVector.y,
    (basePosition.z || 0) + (offsetVector.z || 0)
  );
};

/**
 * Raycast helper for overlay interaction
 */
export class OverlayRaycaster {
  private raycaster = new Raycaster();
  
  /**
   * Perform raycast against overlay objects only
   * @param camera - Three.js camera
   * @param mousePosition - Normalized mouse coordinates (-1 to 1)
   * @param overlayObjects - Array of overlay objects to test
   * @returns Array of intersection results
   */
  raycastOverlays(
    camera: Camera,
    mousePosition: { x: number; y: number },
    overlayObjects: Object3D[]
  ) {
    const mouseVec = new Vector2(mousePosition.x, mousePosition.y);
    this.raycaster.setFromCamera(mouseVec, camera);
    
    // Filter to only interactive overlays
    const interactiveObjects = overlayObjects.filter(obj => 
      obj.userData?.interactive !== false
    );
    
    const intersections = this.raycaster.intersectObjects(interactiveObjects, true);
    
    // Return intersection data with overlay metadata
    return intersections.map(intersection => ({
      ...intersection,
      overlayId: getOverlayId(intersection.object),
      overlayData: intersection.object.userData?.overlayLayer
    }));
  }
}

/**
 * Performance monitoring for 3D overlays
 */
export class Overlay3DPerformanceMonitor {
  private frameCount = 0;
  private lastTime = performance.now();
  private renderTimes: number[] = [];
  
  /**
   * Start monitoring a render frame
   */
  startFrame(): void {
    this.lastTime = performance.now();
  }
  
  /**
   * End monitoring a render frame
   * @param overlayCount - Number of overlays rendered this frame
   */
  endFrame(overlayCount: number): void {
    const currentTime = performance.now();
    const frameTime = currentTime - this.lastTime;
    
    this.renderTimes.push(frameTime);
    this.frameCount++;
    
    // Keep only last 60 frames for moving average
    if (this.renderTimes.length > 60) {
      this.renderTimes.shift();
    }
    
    // Log performance warnings
    if (frameTime > 16.67) { // Over 60fps budget
      console.warn(`Overlay render took ${frameTime.toFixed(2)}ms with ${overlayCount} overlays`);
    }
  }
  
  /**
   * Get current performance metrics
   */
  getMetrics() {
    const avgFrameTime = this.renderTimes.reduce((sum, time) => sum + time, 0) / this.renderTimes.length;
    
    return {
      frameCount: this.frameCount,
      averageFrameTime: avgFrameTime,
      currentFPS: this.renderTimes.length > 0 ? 1000 / avgFrameTime : 0,
      lastFrameTime: this.renderTimes[this.renderTimes.length - 1] || 0
    };
  }
  
  /**
   * Reset performance metrics
   */
  reset(): void {
    this.frameCount = 0;
    this.renderTimes = [];
  }
}

/**
 * Utility for managing 3D overlay visibility based on camera distance
 */
export class DistanceBasedVisibility {
  /**
   * Calculate overlay visibility based on distance from camera
   * @param overlayPosition - Overlay world position
   * @param cameraPosition - Camera world position
   * @param minDistance - Minimum distance for full visibility
   * @param maxDistance - Maximum distance before fade out
   * @returns Opacity value (0-1)
   */
  static calculateOpacity(
    overlayPosition: Vector3,
    cameraPosition: Vector3,
    minDistance: number = 5,
    maxDistance: number = 50
  ): number {
    const distance = overlayPosition.distanceTo(cameraPosition);
    
    if (distance <= minDistance) {
      return 1;
    } else if (distance >= maxDistance) {
      return 0;
    } else {
      // Linear fade between min and max distance
      return 1 - (distance - minDistance) / (maxDistance - minDistance);
    }
  }
  
  /**
   * Apply distance-based visibility to an overlay object
   * @param object - Three.js object
   * @param cameraPosition - Camera position
   * @param config - Visibility configuration
   */
  static applyDistanceVisibility(
    object: Object3D,
    cameraPosition: Vector3,
    config: {
      minDistance?: number;
      maxDistance?: number;
      fadeType?: 'opacity' | 'scale' | 'both';
    } = {}
  ): void {
    const { minDistance = 5, maxDistance = 50, fadeType = 'opacity' } = config;
    const opacity = this.calculateOpacity(object.position, cameraPosition, minDistance, maxDistance);
    
    if (fadeType === 'opacity' || fadeType === 'both') {
      // Apply opacity to materials
      object.traverse((child) => {
        if (child instanceof Object3D && (child as any).material) {
          const material = (child as any).material;
          if (material.transparent !== undefined) {
            material.transparent = true;
            material.opacity = opacity;
          }
        }
      });
    }
    
    if (fadeType === 'scale' || fadeType === 'both') {
      // Apply scale fade
      const scale = Math.max(0.1, opacity);
      object.scale.setScalar(scale);
    }
  }
}

/**
 * Animation utilities for 3D overlays
 */
export class Overlay3DAnimation {
  /**
   * Create a smooth position interpolation
   * @param object - Three.js object to animate
   * @param targetPosition - Target world position
   * @param duration - Animation duration in milliseconds
   * @param easing - Easing function
   * @returns Promise that resolves when animation completes
   */
  static animatePosition(
    object: Object3D,
    targetPosition: Vector3,
    duration: number = 500,
    easing: (t: number) => number = (t) => t * t * (3 - 2 * t) // smoothstep
  ): Promise<void> {
    return new Promise((resolve) => {
      const startPosition = object.position.clone();
      const startTime = performance.now();
      
      const animate = () => {
        const elapsed = performance.now() - startTime;
        const progress = Math.min(elapsed / duration, 1);
        const easedProgress = easing(progress);
        
        object.position.lerpVectors(startPosition, targetPosition, easedProgress);
        
        if (progress < 1) {
          requestAnimationFrame(animate);
        } else {
          resolve();
        }
      };
      
      requestAnimationFrame(animate);
    });
  }
  
  /**
   * Create a pulsing scale animation
   * @param object - Three.js object to animate
   * @param minScale - Minimum scale factor
   * @param maxScale - Maximum scale factor
   * @param speed - Animation speed
   */
  static createPulseAnimation(
    object: Object3D,
    minScale: number = 0.8,
    maxScale: number = 1.2,
    speed: number = 2
  ): () => void {
    const originalScale = object.scale.clone();
    let animationId: number;
    
    const animate = () => {
      const time = performance.now() * 0.001 * speed;
      const scale = minScale + (maxScale - minScale) * (Math.sin(time) * 0.5 + 0.5);
      
      object.scale.copy(originalScale).multiplyScalar(scale);
      animationId = requestAnimationFrame(animate);
    };
    
    animate();
    
    // Return cleanup function
    return () => {
      if (animationId) {
        cancelAnimationFrame(animationId);
        object.scale.copy(originalScale);
      }
    };
  }
}