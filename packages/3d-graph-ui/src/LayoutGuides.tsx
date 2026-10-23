import React from "react";
import { DoubleSide } from "three";
import { Line } from "@react-three/drei";
import { observer } from "mobx-react";
import { useStores } from "./context/RootStoreContext";
import type { LayoutGuide, LayoutTube } from "./layouts/types";

// Guides are never picked: a wall in front of a node must not take its hover.
const noRaycast = () => {};

const ring = ({ center, radius }: LayoutTube, y: number) =>
  Array.from({ length: 65 }, (_, i) => {
    const angle = (i * Math.PI) / 32;
    return [
      center.x + radius * Math.cos(angle),
      y,
      center.z + radius * Math.sin(angle),
    ] as [number, number, number];
  });

/** A faint wall with a rim around its top and its bottom (#1401). */
const Tube: React.FC<{ guide: LayoutGuide; tube: LayoutTube }> = ({
  guide,
  tube,
}) => (
  <group>
    <mesh
      position={[tube.center.x, tube.center.y, tube.center.z]}
      raycast={noRaycast}
    >
      <cylinderGeometry
        args={[tube.radius, tube.radius, tube.height, 64, 1, true]}
      />
      <meshBasicMaterial
        color={guide.color}
        transparent
        opacity={tube.wallOpacity}
        depthWrite={false}
        side={DoubleSide}
      />
    </mesh>
    {[1, -1].map((side) => (
      <Line
        key={side}
        points={ring(tube, tube.center.y + (side * tube.height) / 2)}
        color={guide.color}
        opacity={guide.opacity}
        transparent
        raycast={noRaycast}
      />
    ))}
  </group>
);

const LayoutGuides: React.FC = observer(() => {
  const { output } = useStores();
  return (
    <>
      {output.guides.map((guide) =>
        guide.tube ? (
          <Tube key={guide.id} guide={guide} tube={guide.tube} />
        ) : (
          guide.points.length > 1 && (
            <Line
              key={guide.id}
              points={guide.points.map(
                (p) => [p.x, p.y, p.z] as [number, number, number],
              )}
              color={guide.color}
              opacity={guide.opacity}
              transparent
              raycast={noRaycast}
            />
          )
        ),
      )}
    </>
  );
});
export default LayoutGuides;
