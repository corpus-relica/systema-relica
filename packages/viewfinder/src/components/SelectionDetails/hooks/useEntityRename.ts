import { useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { portalWs } from "../../../socket";
import { EntityActions, EntityEvents } from "@relica/websocket-contracts";
import { useStores } from "../../../context/RootStoreContext";
import { isUid, type Uid } from "@relica/types";

/** The React Query caches whose answers carry entity names. */
export const NAME_BEARING_QUERY_KEYS = [
  "factDetails",
  "entityDetails",
  "entityDetailsBatch",
  "entityModels",
  "kindModel",
  "entityType",
];

/**
 * Subscribe to the `entity:renamed` broadcast (#833) and invalidate the
 * name-bearing React Query caches so any tab/session — including the one that
 * issued the rename — re-fetches and re-renders with the new name. Mount once,
 * high in the tree (e.g. the main layout), inside the QueryClientProvider.
 *
 * Refreshes the React Query–backed detail/model/fact panels AND updates the
 * MobX `FactDataStore` (the 3D graph's source) so node/edge labels re-render
 * live alongside the panels.
 */
export const useEntityRenameSubscription = () => {
  const queryClient = useQueryClient();
  const { factDataStore } = useStores() as any;

  useEffect(() => {
    const handler = (payload?: { entity_uid?: Uid; new_name?: string }) => {
      // Update the 3D graph's in-memory facts so node/edge labels change live.
      if (
        payload &&
        // UIDs arrive as text (#33); a number check ignored every event.
        isUid(payload.entity_uid) &&
        typeof payload.new_name === "string"
      ) {
        factDataStore?.renameEntity(payload.entity_uid, payload.new_name);
      }

      // Refresh the React Query–backed detail/fact panels.
      for (const key of NAME_BEARING_QUERY_KEYS) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    };

    portalWs.on(EntityEvents.RENAMED, handler);
    return () => portalWs.off(EntityEvents.RENAMED, handler);
  }, [queryClient, factDataStore]);
};

/**
 * Rename an entity by UID (#833).
 *
 * The rename propagates server-side across every UID-paired name column; here
 * we fire the request and refresh the fact currently shown in the panel.
 * Cross-tab / broader graph refresh is handled by the `entity:renamed`
 * broadcast subscription, which the initiating tab also receives.
 */
export const useEntityRenameMutation = (factUid: Uid | null) => {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async ({
      entityUid,
      newName,
    }: {
      entityUid: Uid;
      newName: string;
    }) => {
      return portalWs.sendRequest(EntityActions.RENAME, {
        entity_uid: entityUid,
        new_name: newName,
      });
    },
    onSuccess: () => {
      if (factUid) {
        queryClient.invalidateQueries({ queryKey: ["factDetails", factUid] });
      }
    },
    onError: (error) => {
      console.error("Failed to rename entity:", error);
    },
  });

  return {
    renameEntity: mutation.mutate,
    isRenaming: mutation.isPending,
    // Archivist's refusal or denial (#1074), shown next to the field
    renameError: mutation.error ? (mutation.error as Error).message : null,
    resetRenameError: mutation.reset,
  };
};
