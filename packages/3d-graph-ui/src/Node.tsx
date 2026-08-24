import React, { useState, useRef, useEffect } from "react";
import * as THREE from "three";
import { Billboard, Plane, Text } from "@react-three/drei";
import { useStores } from "./context/RootStoreContext";
import { observer } from "mobx-react";
import AffordanceStrip from "./AffordanceStrip";

export interface NodeLabelProps {
  key: number;
  id: number;
  name: string;
  color: string;
  hovered: boolean;
}

const PLANE_PADDING = 0.5;

// #908 Task 4: the label lost its `pos` prop. React owns label existence and
// text/hover/selection state; position comes imperatively from the typed
// position array — the billboard group registers itself in
// rootStore.labelGroups and PositionsDriver's useFrame moves it per tick.
// The always-mounted label IS the node visual and click target (operator
// revision: no marker geometry).
const NodeLabel: React.FC<NodeLabelProps> = observer(
  ({ id, name, color, hovered }) => {
    const rootStore = useStores();
    const { selectedNode, simulationStore } = rootStore;
    const groupRef = useRef<THREE.Group>(null);
    const [planeDimensions, setPlaneDimensions] = useState<[number, number]>([
      0, 0,
    ]);

    useEffect(() => {
      const group = groupRef.current;
      if (!group) return;
      // position immediately so a freshly mounted label doesn't flash at the
      // origin before the next simulation tick
      const p = simulationStore.getPositionOf(id);
      if (p) group.position.set(p.x, p.y, p.z);
      rootStore.labelGroups.set(id, group);
      return () => {
        rootStore.labelGroups.delete(id);
      };
    }, [id, rootStore, simulationStore]);

    // Size the backing plane from troika's sync callback — fires once per text
    // (re)layout (content or fontSize change), NOT per frame. (#907 Task 1)
    const handleTextSync = (troika: any) => {
      const blockBounds = troika?.textRenderInfo?.blockBounds;
      if (!blockBounds) return;
      const [minX, minY, maxX, maxY] = blockBounds;
      const width = maxX - minX + PLANE_PADDING + 0.3;
      const height = maxY - minY + PLANE_PADDING;
      setPlaneDimensions((prev) =>
        prev[0] === width && prev[1] === height ? prev : [width, height]
      );
    };

    const userData = { uid: id, type: "node" };

    return (
      <Billboard ref={groupRef} follow>
        <Plane
          userData={userData}
          args={planeDimensions}
          material-color={color}
          position={[0, 0.07, -0.01]}
          visible={selectedNode !== id}
        />
        <Text
          userData={userData}
          onSync={handleTextSync}
          fontSize={selectedNode === id ? 1.5 : 0.55}
          outlineColor={selectedNode === id ? "#333" : "transparent"}
          outlineWidth={selectedNode === id ? 0.01 : 0}
          color={selectedNode === id ? color : "#333"}
          anchorX="center"
          anchorY="middle"
          position={[0, 0, 0]}
          maxWidth={selectedNode === id ? 20 : 10}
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
  }
);

export default NodeLabel;
