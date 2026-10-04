import React from "react";
import { Line } from "@react-three/drei";
import { observer } from "mobx-react";
import { useStores } from "./context/RootStoreContext";

const LayoutGuides: React.FC = observer(() => {
  const { output } = useStores();
  return (
    <>
      {output.guides
        .filter((guide) => guide.points.length > 1)
        .map((guide) => (
          <Line
            key={guide.id}
            points={guide.points.map(
              (p) => [p.x, p.y, p.z] as [number, number, number],
            )}
            color={guide.color}
            opacity={guide.opacity}
            transparent
            raycast={() => {}}
          />
        ))}
    </>
  );
});
export default LayoutGuides;
