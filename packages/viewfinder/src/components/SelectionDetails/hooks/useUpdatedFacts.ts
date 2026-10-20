import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Fact } from "@relica/types";
import { PortalSystemEvents } from "@relica/websocket-contracts";
import { portalWs } from "../../../socket";
import { useStores } from "../../../context/RootStoreContext";
import { NAME_BEARING_QUERY_KEYS } from "./useEntityRename";

/**
 * Subscribe to `system:updatedFacts` (#1377): facts this session's
 * environment holds, rewritten in the graph by anyone (an edit, a rename, a
 * collection update), as Aperture now stores them. Replaces them in the
 * `FactDataStore` (the 3D graph's source) and refreshes the name-bearing
 * panels. Every open session of the environment hears it, the editor's
 * included (which `entity:renamed` / `fact:updated` already updated: the
 * second application changes nothing). Mount once, high in the tree, inside
 * the QueryClientProvider.
 */
export const useUpdatedFactsSubscription = () => {
  const queryClient = useQueryClient();
  const { factDataStore } = useStores() as any;

  useEffect(() => {
    const handler = (payload?: { facts?: Fact[] }) => {
      const facts = payload?.facts ?? [];
      if (facts.length === 0) return;
      factDataStore?.updateFacts(facts);
      for (const key of NAME_BEARING_QUERY_KEYS) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
    };

    portalWs.on(PortalSystemEvents.UPDATED_FACTS, handler);
    return () => portalWs.off(PortalSystemEvents.UPDATED_FACTS, handler);
  }, [queryClient, factDataStore]);
};
