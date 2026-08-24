import { useCallback } from "react";
import { PortalUserActions } from "@relica/websocket-contracts";
import { portalSocket } from "../socket";
import { useStores } from "../context/RootStoreContext";

/**
 * #1013: the one place viewfinder asks Portal to unload entities from the
 * current environment. Shared by the graph context menus and the node-label
 * affordance so the two paths cannot drift.
 */
export function useUnloadEntity() {
  const rootStore = useStores();
  const { authStore } = rootStore;

  const unloadEntity = useCallback(
    (uid: number) => {
      portalSocket.send(PortalUserActions.UNLOAD_ENTITY, {
        userId: authStore.userId,
        environmentId: rootStore.environmentId,
        uid,
      });
    },
    [rootStore, authStore],
  );

  const unloadEntities = useCallback(
    (uids: number[]) => {
      portalSocket.send(PortalUserActions.UNLOAD_ENTITIES, {
        userId: authStore.userId,
        environmentId: rootStore.environmentId,
        uids,
      });
    },
    [rootStore, authStore],
  );

  return { unloadEntity, unloadEntities };
}
