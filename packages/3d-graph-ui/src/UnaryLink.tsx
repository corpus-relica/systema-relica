import type { Uid } from "@relica/types";
import React, { useRef, useEffect } from "react";
import * as THREE from "three";
import { Torus, Billboard, Text } from "@react-three/drei";
import type { EdgeAppearance } from "./layouts/types";
import { useStores } from "./context/RootStoreContext";
import {
  PRIMARY_RADIUS,
  MEDIUM_RADIUS,
  TORUS_MINOR_SEGMENTS,
  TORUS_MAJOR_SEGMENTS,
  TORUS_ARC_LENGTH,
  THIN_TORUS_ARC_LENGTH,
  TORUS_ROTATION_ANGLE,
  CONE_ROTATION_ANGLE,
  UNARY_LINK_X_OFFSET,
  UNARY_LINK_Y_OFFSET,
  UNARY_BILLBOARD_X_OFFSET,
  UNARY_BILLBOARD_Y_OFFSET,
  CONE_X_OFFSET,
  CONE_Y_OFFSET,
  CONE_RADIUS,
  CONE_HEIGHT,
  CONE_SEGMENTS,
  TEXT_FONT_SIZE,
  TEXT_Z_OFFSET,
} from "./constants";

import { TEXT_HIGHLIGHT_COLOR } from "./colors";

export interface UnaryLinkProps {
  hovered: boolean;
  pos: [number, number, number];
  linksLength: number;
  idx: number;
  id: Uid;
  offset: number;
  label: string;
  appearance: EdgeAppearance;
  nodeExtent: number;
}

// Constants now imported from ./constants.ts

const TEXT_POSITION = new THREE.Vector3(0, 0, TEXT_Z_OFFSET);

// #908 Task 7: wraps one node's unary/self-loop cluster in a group that is
// positioned IMPERATIVELY from the typed position array (registered in
// rootStore.unaryGroups, moved by NodesInstanced's frame loop) — children
// (UnaryLink) render node-relative at [0,0,0]. Self-loops are rare, so they
// stay per-object; only their per-frame position leaves React.
export const UnaryCluster: React.FC<{
  nodeUid: Uid;
  children: React.ReactNode;
}> = ({ nodeUid, children }) => {
  const rootStore = useStores();
  const groupRef = useRef<THREE.Group>(null);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const p = rootStore.displayPositions.getPositionOf(nodeUid);
    if (p) group.position.set(p.x, p.y, p.z);
    group.scale.setScalar(
      rootStore.cameraLens ? rootStore.viewProjection.scaleAt(nodeUid) : 1,
    );
    rootStore.unaryGroups.set(nodeUid, group);
    return () => {
      rootStore.unaryGroups.delete(nodeUid);
    };
  }, [nodeUid, rootStore]);

  return <group ref={groupRef}>{children}</group>;
};

const UnaryLink: React.FC<UnaryLinkProps> = ({
  offset,
  id,
  idx,
  pos,
  linksLength,
  hovered,
  label,
  appearance,
  nodeExtent,
}) => {
  const { color, width, opacity } = appearance;
  const loopScale = Math.max(1, nodeExtent / 1.618);

  const userData = { uid: id, type: "link" };

  // Calculate consistent rotation angle for both group and billboard positioning
  const rotationAngle = 2 * Math.PI * ((idx + 1) / linksLength + offset);
  const rotation: [number, number, number] = [0, rotationAngle, 0];

  // Calculate billboard position using the same rotation angle
  const axis = new THREE.Vector3(0, 1, 0); // Rotation around Y axis
  const initialPosition = new THREE.Vector3(
    UNARY_BILLBOARD_X_OFFSET * loopScale,
    UNARY_BILLBOARD_Y_OFFSET * loopScale,
    0,
  );
  initialPosition.applyAxisAngle(axis, rotationAngle);
  initialPosition.x += pos[0];
  initialPosition.y += pos[1];
  initialPosition.z += pos[2];

  const billboardPos: [number, number, number] = [
    initialPosition.x,
    initialPosition.y,
    initialPosition.z,
  ];

  return (
    <>
      <group userData={userData} rotation={rotation} position={pos}>
        <Torus
          userData={userData}
          rotation={[0, 0, TORUS_ROTATION_ANGLE]}
          position={[
            UNARY_LINK_X_OFFSET * loopScale,
            UNARY_LINK_Y_OFFSET * loopScale,
            0,
          ]}
          args={[
            PRIMARY_RADIUS * loopScale,
            Math.max(MEDIUM_RADIUS, width),
            TORUS_MINOR_SEGMENTS,
            TORUS_MAJOR_SEGMENTS,
            TORUS_ARC_LENGTH,
          ]}
          visible={false}
        />
        <Torus
          userData={userData}
          rotation={[0, 0, TORUS_ROTATION_ANGLE]}
          position={[
            UNARY_LINK_X_OFFSET * loopScale,
            UNARY_LINK_Y_OFFSET * loopScale,
            0,
          ]}
          args={[
            PRIMARY_RADIUS * loopScale,
            width,
            TORUS_MINOR_SEGMENTS,
            TORUS_MAJOR_SEGMENTS,
            THIN_TORUS_ARC_LENGTH,
          ]}
        >
          <meshBasicMaterial
            color={color}
            opacity={opacity}
            transparent={opacity < 1}
            depthWrite={opacity === 1}
          />
        </Torus>
        <mesh
          userData={userData}
          position={[CONE_X_OFFSET * loopScale, CONE_Y_OFFSET * loopScale, 0]}
          rotation={[0, 0, CONE_ROTATION_ANGLE]}
        >
          <coneGeometry
            args={[
              (CONE_RADIUS * width) / 0.05,
              (CONE_HEIGHT * width) / 0.05,
              CONE_SEGMENTS,
            ]}
          />
          <meshBasicMaterial
            color={color}
            opacity={opacity}
            transparent={opacity < 1}
            depthWrite={opacity === 1}
          />
        </mesh>
      </group>

      {hovered && (
        <Billboard position={billboardPos} rotation={rotation} follow>
          <Text
            userData={userData}
            fontSize={TEXT_FONT_SIZE}
            color={TEXT_HIGHLIGHT_COLOR}
            anchorX="center"
            anchorY="middle"
            position={TEXT_POSITION}
          >
            {label}
          </Text>
        </Billboard>
      )}
    </>
  );
};

export default UnaryLink;
