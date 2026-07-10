import React, { useState } from "react";
import { Billboard, Plane, Text } from "@react-three/drei";
import { Position } from "./types";
import { useStores } from "./context/RootStoreContext";
import { observer } from "mobx-react";

export interface NodeProps {
  key: number;
  id: number;
  name: string;
  pos: Position;
  color: string;
  hovered: boolean;
}

const PLANE_PADDING = 0.5;

const Node: React.FC<NodeProps> = observer(
  ({ id, name, pos, color, hovered }) => {
    const { selectedNode } = useStores();
    const [planeDimensions, setPlaneDimensions] = useState<[number, number]>([
      0, 0,
    ]);

    // Size the backing plane from troika's sync callback — fires once per text
    // (re)layout (content or fontSize change), NOT per frame. Replaces the old
    // useFrame+setState bounds polling (#907 Task 1), which forced a React
    // state update on every node every frame even while the graph was idle.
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

    const { x, y, z }: Position = pos;
    const userData = { uid: id, type: "node" };

    return (
      <group>
        <Billboard position={[x, y, z]} follow>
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
        </Billboard>
      </group>
    );
  }
);

export default Node;
