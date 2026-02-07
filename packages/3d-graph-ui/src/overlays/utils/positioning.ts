import { Vector2, Vector3 as ThreeVector3, Camera } from 'three';
import { Vector2 as OverlayVector2, Vector3 as OverlayVector3, OverlayPosition } from '../types';

/**
 * Utility functions for overlay positioning calculations
 */

/**
 * Convert world-space coordinates to screen-space coordinates
 * @param worldPosition - 3D world position
 * @param camera - Three.js camera instance
 * @param canvas - Canvas element for viewport dimensions
 * @returns Screen coordinates in pixels
 */
export const worldToScreen = (
  worldPosition: OverlayVector3,
  camera: Camera,
  canvas: HTMLCanvasElement
): OverlayVector2 => {
  const vector = new ThreeVector3(worldPosition.x, worldPosition.y, worldPosition.z);
  vector.project(camera);

  // Convert normalized device coordinates to screen coordinates
  const x = (vector.x * 0.5 + 0.5) * canvas.clientWidth;
  const y = (vector.y * -0.5 + 0.5) * canvas.clientHeight;

  return { x, y };
};

/**
 * Convert screen-space coordinates to normalized device coordinates
 * @param screenPosition - Screen position in pixels
 * @param canvas - Canvas element for viewport dimensions
 * @returns Normalized coordinates (-1 to 1)
 */
export const screenToNDC = (
  screenPosition: OverlayVector2,
  canvas: HTMLCanvasElement
): OverlayVector2 => {
  const x = (screenPosition.x / canvas.clientWidth) * 2 - 1;
  const y = -(screenPosition.y / canvas.clientHeight) * 2 + 1;
  
  return { x, y };
};

/**
 * Get the canvas element from the React Three Fiber scene
 * @returns Canvas element or null if not found
 */
export const getCanvasElement = (): HTMLCanvasElement | null => {
  return document.querySelector('canvas');
};

/**
 * Calculate final screen position for an overlay layer
 * @param position - Overlay position configuration
 * @param camera - Three.js camera (required for world-space positioning)
 * @param canvas - Canvas element (required for world-space positioning)
 * @returns Final screen coordinates in pixels
 */
export const calculateScreenPosition = (
  position: OverlayPosition,
  camera?: Camera,
  canvas?: HTMLCanvasElement
): OverlayVector2 => {
  if (position.anchor === 'screen') {
    // Direct screen-space positioning
    const coords = position.coordinates as OverlayVector2;
    const offset = position.offset as OverlayVector2 || { x: 0, y: 0 };
    
    return {
      x: coords.x + offset.x,
      y: coords.y + offset.y
    };
  } else if (position.anchor === 'world') {
    // World-space to screen-space conversion
    if (!camera || !canvas) {
      console.warn('Camera and canvas required for world-space positioning');
      return { x: 0, y: 0 };
    }
    
    const worldCoords = position.coordinates as OverlayVector3;
    const screenCoords = worldToScreen(worldCoords, camera, canvas);
    const offset = position.offset as OverlayVector2 || { x: 0, y: 0 };
    
    return {
      x: screenCoords.x + offset.x,
      y: screenCoords.y + offset.y
    };
  }
  
  return { x: 0, y: 0 };
};

/**
 * Check if a screen position is within the canvas viewport
 * @param position - Screen position to check
 * @param canvas - Canvas element for bounds checking
 * @param margin - Optional margin for bounds checking (default: 0)
 * @returns True if position is within bounds
 */
export const isPositionInBounds = (
  position: OverlayVector2,
  canvas: HTMLCanvasElement,
  margin: number = 0
): boolean => {
  return (
    position.x >= -margin &&
    position.y >= -margin &&
    position.x <= canvas.clientWidth + margin &&
    position.y <= canvas.clientHeight + margin
  );
};

/**
 * Clamp position to canvas bounds
 * @param position - Screen position to clamp
 * @param canvas - Canvas element for bounds
 * @param margin - Optional margin for clamping (default: 0)
 * @returns Clamped position
 */
export const clampPositionToBounds = (
  position: OverlayVector2,
  canvas: HTMLCanvasElement,
  margin: number = 0
): OverlayVector2 => {
  return {
    x: Math.max(margin, Math.min(canvas.clientWidth - margin, position.x)),
    y: Math.max(margin, Math.min(canvas.clientHeight - margin, position.y))
  };
};

/**
 * Animation helper for smooth position transitions
 */
export class PositionAnimator {
  private animationId: number | null = null;
  private startTime: number = 0;
  private duration: number = 300; // Default 300ms
  
  constructor(duration: number = 300) {
    this.duration = duration;
  }
  
  /**
   * Animate position from start to end
   * @param startPos - Starting position
   * @param endPos - Ending position
   * @param onUpdate - Update callback
   * @param onComplete - Completion callback
   */
  animatePosition(
    startPos: OverlayVector2,
    endPos: OverlayVector2,
    onUpdate: (pos: OverlayVector2) => void,
    onComplete?: () => void
  ): void {
    this.stop(); // Cancel any existing animation
    
    this.startTime = performance.now();
    
    const animate = (currentTime: number) => {
      const elapsed = currentTime - this.startTime;
      const progress = Math.min(elapsed / this.duration, 1);
      
      // Easing function (ease-out)
      const eased = 1 - Math.pow(1 - progress, 3);
      
      const currentPos: OverlayVector2 = {
        x: startPos.x + (endPos.x - startPos.x) * eased,
        y: startPos.y + (endPos.y - startPos.y) * eased
      };
      
      onUpdate(currentPos);
      
      if (progress < 1) {
        this.animationId = requestAnimationFrame(animate);
      } else {
        this.animationId = null;
        onComplete?.();
      }
    };
    
    this.animationId = requestAnimationFrame(animate);
  }
  
  /**
   * Stop current animation
   */
  stop(): void {
    if (this.animationId !== null) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }
  
  /**
   * Check if animation is currently running
   */
  get isAnimating(): boolean {
    return this.animationId !== null;
  }
}