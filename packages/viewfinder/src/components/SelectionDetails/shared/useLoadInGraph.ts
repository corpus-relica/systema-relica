import { PortalUserActions } from "@relica/websocket-contracts";
import { portalSocket } from "../../../socket";
import { useStores } from "../../../context/RootStoreContext";

/**
 * Loads an entity into the graph and selects it, as a click on a name in a
 * details panel does (same two steps as Role.tsx).
 */
export const useLoadInGraph = () => {
  const rootStore = useStores();
  return (uid: number) => {
    const userId = rootStore.authStore.userId;
    const environmentId = rootStore.environmentId;
    portalSocket.send(PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY, {
      uid,
      userId,
      environmentId,
    });
    portalSocket.send(PortalUserActions.SELECT_ENTITY, {
      uid,
      userId,
      environmentId,
    });
  };
};
