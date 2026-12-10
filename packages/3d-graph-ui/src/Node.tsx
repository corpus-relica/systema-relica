import type { Uid } from "@relica/types";
import React, { useState, useRef, useEffect, useMemo } from "react";
import * as THREE from "three";
import { Billboard, Plane, Text } from "@react-three/drei";
import { useStores } from "./context/RootStoreContext";
import { observer } from "mobx-react";
import AffordanceStrip from "./AffordanceStrip";
import type { NodeAppearance } from "./layouts/types";

export interface NodeLabelProps {
  id: Uid;
  name: string;
  appearance: NodeAppearance;
  hovered: boolean;
}

const PLANE_PADDING = 0.5;
const BORDER_WIDTH = 0.045;

// #908 Task 4: the label lost its `pos` prop. React owns label existence and
// text/hover/selection state; position comes imperatively from the typed
// position array — the billboard group registers itself in
// rootStore.labelGroups and PositionsDriver's useFrame moves it per tick.
// The always-mounted label IS the node visual and click target (operator
// revision: no marker geometry).
const NodeLabel: React.FC<NodeLabelProps> = observer(
  ({ id, name, appearance, hovered }) => {
    const rootStore = useStores();
    const { selectedNode, displayPositions: positions } = rootStore;
    const groupRef = useRef<THREE.Group>(null);
    const [planeDimensions, setPlaneDimensions] = useState<[number, number]>([
      0, 0,
    ]);

    useEffect(() => {
      const group = groupRef.current;
      if (!group) return;
      // position immediately so a freshly mounted label doesn't flash at the
      // origin before the next simulation tick
      const p = positions.getPositionOf(id);
      if (p) group.position.set(p.x, p.y, p.z);
      group.scale.setScalar(
        rootStore.cameraLens ? rootStore.viewProjection.scaleAt(id) : 1,
      );
      rootStore.labelGroups.set(id, group);
      return () => {
        rootStore.labelGroups.delete(id);
      };
    }, [id, rootStore, positions]);

    // Size the backing plane from troika's sync callback — fires once per text
    // (re)layout (content or fontSize change), NOT per frame. (#907 Task 1)
    const handleTextSync = (troika: any) => {
      const blockBounds = troika?.textRenderInfo?.blockBounds;
      if (!blockBounds) return;
      const [minX, minY, maxX, maxY] = blockBounds;
      const width = Math.max(
        0.5,
        maxX - minX + (PLANE_PADDING + 0.3) * appearance.scale,
      );
      const height = Math.max(
        0.5,
        maxY - minY + PLANE_PADDING * appearance.scale,
      );
      setPlaneDimensions((prev) =>
        prev[0] === width && prev[1] === height ? prev : [width, height],
      );
    };

    // A ring and inset fill share one plane without overlapping surfaces. This
    // avoids depth fighting and keeps a constant two backing draws per outline.
    const borderWidth = appearance.border ? BORDER_WIDTH : 0;
    const innerDimensions: [number, number] = [
      Math.max(0, planeDimensions[0] - borderWidth * 2),
      Math.max(0, planeDimensions[1] - borderWidth * 2),
    ];
    const borderShape = useMemo(() => {
      if (
        !borderWidth ||
        planeDimensions[0] <= borderWidth * 2 ||
        planeDimensions[1] <= borderWidth * 2
      )
        return null;
      const [w, h] = planeDimensions.map((value) => value / 2);
      const shape = new THREE.Shape();
      shape.moveTo(-w, -h);
      shape.lineTo(w, -h);
      shape.lineTo(w, h);
      shape.lineTo(-w, h);
      shape.closePath();
      const hole = new THREE.Path();
      const x = w - borderWidth,
        y = h - borderWidth;
      hole.moveTo(-x, -y);
      hole.lineTo(-x, y);
      hole.lineTo(x, y);
      hole.lineTo(x, -y);
      hole.closePath();
      shape.holes.push(hole);
      return shape;
    }, [planeDimensions, borderWidth]);

    const userData = { uid: id, type: "node" };

    return (
      <Billboard ref={groupRef} follow>
        <Plane
          userData={userData}
          args={innerDimensions}
          material-color={appearance.background}
          position={[0, 0.07, -0.01]}
        />
        {borderShape && (
          <mesh userData={userData} position={[0, 0.07, -0.01]}>
            <shapeGeometry args={[borderShape]} />
            <meshBasicMaterial color={appearance.border!} />
          </mesh>
        )}
        <Text
          userData={userData}
          onSync={handleTextSync}
          fontSize={(selectedNode === id ? 1.5 : 0.55) * appearance.scale}
          outlineColor={selectedNode === id ? "#333" : "transparent"}
          outlineWidth={selectedNode === id ? 0.01 : 0}
          color={appearance.text}
          anchorX="center"
          anchorY="middle"
          position={[0, 0, 0]}
          maxWidth={(selectedNode === id ? 20 : 10) * appearance.scale}
        >
          {hovered || selectedNode === id ? id + " : " + name : name}
        </Text>
        {hovered && (
          <AffordanceStrip
            uid={id}
            labelWidth={planeDimensions[0]}
            labelHeight={planeDimensions[1]}
          />
        )}
      </Billboard>
    );
  },
);

export default NodeLabel;
