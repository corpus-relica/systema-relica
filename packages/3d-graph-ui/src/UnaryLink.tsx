import React from "react";
import * as THREE from "three";
import { Torus, Billboard, Text } from "@react-three/drei";
import {
  PRIMARY_RADIUS,
  SMALL_RADIUS,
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

import {
  TEXT_HIGHLIGHT_COLOR,
} from "./colors";

export interface UnaryLinkProps {
  hovered: boolean;
  pos: [number, number, number];
  linksLength: number;
  idx: number;
  id: number;
  offset: number;
  label: string;
  color: string;
}

// Constants now imported from ./constants.ts

const UnaryLink: React.FC<UnaryLinkProps> = ({
  offset,
  id,
  idx,
  pos,
  linksLength,
  hovered,
  label,
  color,
}) => {
  // const color = hovered ? 0xff0000 : 0x00ff00;
  const curve = new THREE.EllipseCurve(
    UNARY_LINK_X_OFFSET,
    0, // ax, aY
    PRIMARY_RADIUS,
    PRIMARY_RADIUS, // xRadius, yRadius
    TORUS_ROTATION_ANGLE,
    TORUS_ARC_LENGTH, // aStartAngle, aEndAngle
    false, // aClockwise
    0, // aRotation
  );
  // Create materials for torus components
  const mat = new THREE.MeshBasicMaterial({ color: 0xffff00 });
  const mat2 = new THREE.MeshBasicMaterial({ color: color });

  const userData = { uid: id, type: "link" };

  // Calculate consistent rotation angle for both group and billboard positioning
  const rotationAngle = 2 * Math.PI * ((idx + 1) / linksLength + offset);
  const rotation: [number, number, number] = [0, rotationAngle, 0];
  
  // Calculate billboard position using the same rotation angle
  const axis = new THREE.Vector3(0, 1, 0); // Rotation around Y axis
  const initialPosition = new THREE.Vector3(UNARY_BILLBOARD_X_OFFSET, UNARY_BILLBOARD_Y_OFFSET, 0);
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
      <group
        userData={userData}
        rotation={rotation}
        position={pos}
      >
        <Torus
          userData={userData}
          material={mat}
          rotation={[0, 0, TORUS_ROTATION_ANGLE]}
          position={[UNARY_LINK_X_OFFSET, UNARY_LINK_Y_OFFSET, 0]}
          args={[PRIMARY_RADIUS, MEDIUM_RADIUS, TORUS_MINOR_SEGMENTS, TORUS_MAJOR_SEGMENTS, TORUS_ARC_LENGTH]}
          visible={false}
        />
        <Torus
          userData={userData}
          material={mat2}
          rotation={[0, 0, TORUS_ROTATION_ANGLE]}
          position={[UNARY_LINK_X_OFFSET, UNARY_LINK_Y_OFFSET, 0]}
          args={[PRIMARY_RADIUS, SMALL_RADIUS, TORUS_MINOR_SEGMENTS, TORUS_MAJOR_SEGMENTS, THIN_TORUS_ARC_LENGTH]}
        />
        <mesh
          userData={userData}
          position={[CONE_X_OFFSET, CONE_Y_OFFSET, 0]}
          rotation={[0, 0, CONE_ROTATION_ANGLE]}
        >
          <coneGeometry args={[CONE_RADIUS, CONE_HEIGHT, CONE_SEGMENTS]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </group>

      {hovered && (
        <Billboard
          position={billboardPos}
          rotation={rotation}
          follow
        >
          <Text
            userData={userData}
            fontSize={TEXT_FONT_SIZE}
            color={TEXT_HIGHLIGHT_COLOR}
            anchorX="center"
            anchorY="middle"
            position={new THREE.Vector3(0, 0, TEXT_Z_OFFSET)}
          >
            {label}
          </Text>
        </Billboard>
      )}
    </>
  );
};

export default UnaryLink;
