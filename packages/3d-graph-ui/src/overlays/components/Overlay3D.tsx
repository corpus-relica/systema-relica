import React, { forwardRef, useEffect, useRef } from 'react';
import { Object3D, Mesh, Vector3, BufferGeometry, Material, Group } from 'three';
import { useFrame } from '@react-three/fiber';
import { observer } from 'mobx-react';
import { OverlayPosition, Vector3 as OverlayVector3 } from '../types';

/**
 * Properties for 3D overlay components
 */
interface Overlay3DProps {
  /** Position configuration for the overlay */
  position?: OverlayPosition;
  /** Whether the overlay is visible */
  visible?: boolean;
  /** Whether the overlay is interactive */
  interactive?: boolean;
  /** Z-index for layer ordering */
  zIndex?: number;
  /** Children components */
  children?: React.ReactNode;
  /** Custom object reference callback */
  onObjectRef?: (object: Object3D | null) => void;
  /** Animation configuration */
  animation?: {
    rotation?: { x?: number; y?: number; z?: number };
    scale?: { factor: number; speed: number };
    float?: { amplitude: number; speed: number };
  };
}

/**
 * Base 3D overlay component for React Three Fiber integration.
 * Provides common 3D overlay functionality like positioning, visibility, and animation.
 */
export const Overlay3D = observer(forwardRef<Object3D, Overlay3DProps>(({
  position,
  visible = true,
  interactive = true,
  zIndex = 0,
  children,
  onObjectRef,
  animation
}, ref) => {
  const groupRef = useRef<Group>(null);
  const initialPosition = useRef<Vector3>(new Vector3());

  // Set initial position
  useEffect(() => {
    if (groupRef.current && position && position.anchor === 'world') {
      const coords = position.coordinates as OverlayVector3;
      const offset = position.offset as OverlayVector3 || { x: 0, y: 0, z: 0 };
      
      const worldPosition = new Vector3(
        coords.x + offset.x,
        coords.y + offset.y,
        (coords.z || 0) + (offset.z || 0)
      );
      
      groupRef.current.position.copy(worldPosition);
      initialPosition.current.copy(worldPosition);
    }
  }, [position]);

  // Update visibility and interaction
  useEffect(() => {
    if (groupRef.current) {
      groupRef.current.visible = visible;
      groupRef.current.userData = {
        ...groupRef.current.userData,
        interactive,
        zIndex,
        overlayType: '3d'
      };
    }
  }, [visible, interactive, zIndex]);

  // Handle ref updates
  useEffect(() => {
    if (groupRef.current) {
      onObjectRef?.(groupRef.current);
      
      // Forward ref if provided
      if (typeof ref === 'function') {
        ref(groupRef.current);
      } else if (ref) {
        ref.current = groupRef.current;
      }
    }
    
    return () => {
      onObjectRef?.(null);
    };
  }, [ref, onObjectRef]);

  // Animation frame updates
  useFrame((state) => {
    if (!groupRef.current || !animation) return;

    const { rotation, scale, float } = animation;
    const time = state.clock.getElapsedTime();

    // Rotation animation
    if (rotation) {
      if (rotation.x !== undefined) {
        groupRef.current.rotation.x = time * rotation.x;
      }
      if (rotation.y !== undefined) {
        groupRef.current.rotation.y = time * rotation.y;
      }
      if (rotation.z !== undefined) {
        groupRef.current.rotation.z = time * rotation.z;
      }
    }

    // Scale animation
    if (scale) {
      const scaleFactor = 1 + Math.sin(time * scale.speed) * (scale.factor - 1);
      groupRef.current.scale.setScalar(scaleFactor);
    }

    // Float animation
    if (float) {
      const floatOffset = Math.sin(time * float.speed) * float.amplitude;
      groupRef.current.position.y = initialPosition.current.y + floatOffset;
    }
  });

  return (
    <group ref={groupRef}>
      {children}
    </group>
  );
}));

/**
 * 3D Highlight Ring Overlay
 * Creates a glowing ring around objects
 */
interface HighlightRingProps extends Overlay3DProps {
  /** Ring radius */
  radius?: number;
  /** Ring color */
  color?: string;
  /** Ring thickness */
  thickness?: number;
}

export const HighlightRing: React.FC<HighlightRingProps> = observer(({
  radius = 1.2,
  color = '#00ff00',
  thickness = 0.05,
  ...overlayProps
}) => {
  return (
    <Overlay3D {...overlayProps}>
      <mesh>
        <torusGeometry args={[radius, thickness, 8, 32]} />
        <meshBasicMaterial 
          color={color} 
          transparent={true} 
          opacity={0.8}
          depthWrite={false}
        />
      </mesh>
    </Overlay3D>
  );
});

/**
 * 3D Badge Overlay
 * Displays a floating badge with text
 */
interface Badge3DProps extends Overlay3DProps {
  /** Badge text content */
  text: string;
  /** Badge background color */
  backgroundColor?: string;
  /** Text color */
  textColor?: string;
  /** Badge size */
  size?: number;
}

export const Badge3D: React.FC<Badge3DProps> = observer(({
  text,
  backgroundColor = '#007bff',
  textColor = 'white',
  size = 0.5,
  ...overlayProps
}) => {
  return (
    <Overlay3D {...overlayProps}>
      {/* Badge background */}
      <mesh>
        <planeGeometry args={[size * 2, size]} />
        <meshBasicMaterial 
          color={backgroundColor}
          transparent={true}
          opacity={0.9}
        />
      </mesh>
      
      {/* TODO: Add text rendering - requires text geometry or texture */}
      {/* For now, just show a colored plane as placeholder */}
    </Overlay3D>
  );
});

/**
 * 3D Glow Effect Overlay
 * Creates a glowing sphere effect
 */
interface GlowEffectProps extends Overlay3DProps {
  /** Glow intensity */
  intensity?: number;
  /** Glow color */
  color?: string;
  /** Glow size */
  size?: number;
}

export const GlowEffect: React.FC<GlowEffectProps> = observer(({
  intensity = 1.0,
  color = '#ffffff',
  size = 1.5,
  ...overlayProps
}) => {
  return (
    <Overlay3D {...overlayProps}>
      <mesh>
        <sphereGeometry args={[size, 32, 32]} />
        <meshBasicMaterial 
          color={color}
          transparent={true}
          opacity={0.3 * intensity}
          depthWrite={false}
        />
      </mesh>
    </Overlay3D>
  );
});

/**
 * 3D Connection Line Overlay
 * Creates lines between objects
 */
interface ConnectionLineProps extends Overlay3DProps {
  /** Start position */
  startPosition: OverlayVector3;
  /** End position */
  endPosition: OverlayVector3;
  /** Line color */
  color?: string;
  /** Line width */
  lineWidth?: number;
}

export const ConnectionLine: React.FC<ConnectionLineProps> = observer(({
  startPosition,
  endPosition,
  color = '#ffffff',
  lineWidth = 1,
  ...overlayProps
}) => {
  const points = [
    new Vector3(startPosition.x, startPosition.y, startPosition.z || 0),
    new Vector3(endPosition.x, endPosition.y, endPosition.z || 0)
  ];

  return (
    <Overlay3D {...overlayProps}>
      <line>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            array={new Float32Array([
              points[0].x, points[0].y, points[0].z,
              points[1].x, points[1].y, points[1].z
            ])}
            count={2}
            itemSize={3}
          />
        </bufferGeometry>
        <lineBasicMaterial color={color} linewidth={lineWidth} />
      </line>
    </Overlay3D>
  );
});

/**
 * 3D Arrow Overlay
 * Creates directional arrows
 */
interface Arrow3DProps extends Overlay3DProps {
  /** Arrow direction vector */
  direction: OverlayVector3;
  /** Arrow length */
  length?: number;
  /** Arrow color */
  color?: string;
}

export const Arrow3D: React.FC<Arrow3DProps> = observer(({
  direction,
  length = 1,
  color = '#ff0000',
  ...overlayProps
}) => {
  const directionVector = new Vector3(direction.x, direction.y, direction.z || 0).normalize();
  
  return (
    <Overlay3D {...overlayProps}>
      <group>
        {/* Arrow shaft */}
        <mesh position={[0, 0, length * 0.4]}>
          <cylinderGeometry args={[0.02, 0.02, length * 0.8]} />
          <meshBasicMaterial color={color} />
        </mesh>
        
        {/* Arrow head */}
        <mesh position={[0, 0, length * 0.9]}>
          <coneGeometry args={[0.08, length * 0.2]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </group>
    </Overlay3D>
  );
});

/**
 * Utility hook for 3D overlay positioning
 */
export const use3DOverlayPosition = (targetPosition: OverlayVector3, offset?: OverlayVector3) => {
  const position = useRef<Vector3>(new Vector3());
  
  useEffect(() => {
    const offsetVector = offset || { x: 0, y: 0, z: 0 };
    position.current.set(
      targetPosition.x + offsetVector.x,
      targetPosition.y + offsetVector.y,
      (targetPosition.z || 0) + (offsetVector.z || 0)
    );
  }, [targetPosition, offset]);
  
  return position.current;
};