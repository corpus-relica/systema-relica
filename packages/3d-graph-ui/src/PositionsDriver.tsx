import React, { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useStores } from "./context/RootStoreContext";

// #908 (operator revision): nodes have NO instanced marker — the always-
// mounted label IS the node visual and click target, exactly as pre-#908.
// This renders nothing; it is the one imperative frame loop that moves the
// label billboards and unary self-loop clusters from SimulationStore's typed
// position array, gated on positionsVersion (idle frames are free). Newly
// mounted groups self-position in their own effects, so the gate is safe.
const PositionsDriver: React.FC = () => {
  const rootStore = useStores();
  const { simulationStore } = rootStore;
  const lastVersion = useRef(-1);

  useFrame(() => {
    const version = simulationStore.positionsVersion;
    if (version === lastVersion.current) return;
    lastVersion.current = version;

    const P = simulationStore.positions;
    rootStore.labelGroups.forEach((group, uid) => {
      const slot = simulationStore.slotOf(uid);
      if (slot === undefined) return;
      group.position.set(P[slot * 3], P[slot * 3 + 1], P[slot * 3 + 2]);
    });
    rootStore.unaryGroups.forEach((group, uid) => {
      const slot = simulationStore.slotOf(uid);
      if (slot === undefined) return;
      group.position.set(P[slot * 3], P[slot * 3 + 1], P[slot * 3 + 2]);
    });
  });

  return null;
};

export default PositionsDriver;
