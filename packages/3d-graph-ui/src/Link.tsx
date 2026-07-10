import React from "react";
import * as THREE from "three";
import { Billboard, Text, Line } from "@react-three/drei";
import { observer } from "mobx-react";
import { Position } from "./types";
import {
  LINE_OFFSET_LENGTH,
  CYLINDER_OFFSET_LENGTH,
  PRIMARY_RADIUS,
  MEDIUM_RADIUS,
  TUBE_RADIUS,
  RADIAL_SEGMENTS,
  TUBULAR_SEGMENTS,
  ELLIPSE_CURVE_POINTS,
  ELLIPSE_END_ANGLE,
  TEXT_FONT_SIZE,
  TEXT_Z_OFFSET,
  CONE_RADIUS,
  CONE_HEIGHT,
  CONE_SEGMENTS,
  CYLINDER_SEGMENTS,
  CYLINDER_SEGMENTS_COMPLEX,
} from "./constants";

import {
  TEXT_HIGHLIGHT_COLOR,
} from "./colors";

export interface LinkProps {
  id: number;
  label: string;
  type: number;
  source: Position;
  target: Position;
  baseColor: string;
  hovered: boolean;
  selected: boolean;
}

// Constants now imported from ./constants.ts

// #907 Task 5: module-scope scratch objects for INTERMEDIATE math only.
// Values that cross into JSX props (midPoint, orientation, conePosition) must
// stay per-render instances — r3f diffs props by reference, so a mutated
// shared instance would be skipped as "unchanged" and the mesh would freeze.
const UP = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _delta = new THREE.Vector3();
const TEXT_POSITION = new THREE.Vector3(0, 0, TEXT_Z_OFFSET);

interface LoopLinkProps {
  id: number;
  origin: Position;
  baseColor: string;
  hovered: boolean;
  selected: boolean;
  label: string;
}

const LoopLink: React.FC<LoopLinkProps> = observer(
  ({ id, origin, baseColor, hovered, selected, label }: LoopLinkProps) => {
    // Create an ellipse curve for unary/self-referential relations
    const curve = new THREE.EllipseCurve(
      origin.x,
      origin.y, // ax, aY
      PRIMARY_RADIUS,
      PRIMARY_RADIUS, // xRadius, yRadius
      0,
      ELLIPSE_END_ANGLE, // aStartAngle, aEndAngle
      false, // aClockwise
      0 // aRotation
    );

    // Convert it to a set of points
    const points = curve.getPoints(ELLIPSE_CURVE_POINTS);
    const color = hovered || selected ? "hotpink" : baseColor;
    const userData = { uid: id, type: "link" };

    return (
      <>
        <Line points={points} color={color} userData={userData} />
        {(hovered || selected) && (
          <Billboard position={[origin.x, origin.y, origin.z]} follow>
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
  }
);

const Link: React.FC<LinkProps> = observer(
  ({
    id,
    type,
    label,
    source,
    target,
    baseColor,
    hovered,
    selected,
  }: LinkProps) => {
    if (
      source.x === target.x &&
      source.y === target.y &&
      source.z === target.z
    ) {
      return (
        <LoopLink
          id={id}
          origin={source}
          baseColor={baseColor}
          hovered={hovered}
          selected={selected}
          label={label}
        />
      );
    }
    _delta.set(target.x - source.x, target.y - source.y, target.z - source.z);
    const centerDistance = _delta.length();
    _dir.copy(_delta).normalize();

    // JSX-bound values: fresh instances per render (see scratch-object note)
    const midPoint = new THREE.Vector3(
      (source.x + target.x) * 0.5,
      (source.y + target.y) * 0.5,
      (source.z + target.z) * 0.5
    );
    const orientation = new THREE.Quaternion().setFromUnitVectors(UP, _dir);
    const conePosition = new THREE.Vector3(
      target.x,
      target.y,
      target.z
    ).addScaledVector(_dir, -LINE_OFFSET_LENGTH);

    // End-inset lengths, computed directly — the old code built six Vector3s
    // (plus an unused BufferGeometry) per link per frame to derive these.
    const lineLength = centerDistance - 2 * LINE_OFFSET_LENGTH;
    const cylinderLength = centerDistance - 2 * CYLINDER_OFFSET_LENGTH;

    const color: string = hovered || selected ? "hotpink" : baseColor;
    const cylinderWidth = selected ? 0.125 : 0.05;

    const userData = { uid: id, type: "link" };

    return (
      <>
        <mesh
          userData={userData}
          position={midPoint}
          quaternion={orientation}
          visible={true}
        >
          <cylinderGeometry
            args={[cylinderWidth, cylinderWidth, lineLength, CYLINDER_SEGMENTS]}
          />
          <meshBasicMaterial color={color} />
        </mesh>
        <mesh
          userData={userData}
          position={midPoint}
          quaternion={orientation}
          visible={false}
        >
          <cylinderGeometry args={[MEDIUM_RADIUS, MEDIUM_RADIUS, cylinderLength, CYLINDER_SEGMENTS_COMPLEX]} />
          <meshBasicMaterial color={color} />
        </mesh>
        {(hovered || selected) && (
          <Billboard position={midPoint} follow>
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
        <mesh
          userData={userData}
          position={conePosition}
          quaternion={orientation}
        >
          <coneGeometry args={[CONE_RADIUS, CONE_HEIGHT, CONE_SEGMENTS]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </>
    );
  }
);

export default Link;
