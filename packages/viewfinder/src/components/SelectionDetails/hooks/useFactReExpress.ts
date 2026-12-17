import { useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { portalWs } from "../../../socket";
import { FactActions, FactEvents } from "@relica/websocket-contracts";
import { useStores } from "../../../context/RootStoreContext";
import { isUid, type Uid } from "@relica/types";

/**
 * Re-expression payload for a single fact (#832, extended #837, #838). Sent flat
 * over FactActions.UPDATE. Forward form (canonical / synonym): only `rel_type_name`.
 * Inverse phrase (#832): all eight lh/rh object + role swap fields present
 * together so the fact stays semantically canonical (the edge reverses as a
 * consequence). Literal direction swap (#837): the four lh/rh object fields only,
 * with `rel_type_name` and roles omitted — `updateFact` is a merge, so omitted
 * keys retain their DB value; the fact's meaning inverts and the edge reverses.
 * Relation-type swap (#838): `rel_type_uid` + `rel_type_name` (the chosen relation
 * kind) plus the four role slots set to null — the old roles belonged to the
 * previous relation kind and don't apply to the new one; the edge relabels.
 * No collection is sent: the fact stays in its collection, and Archivist
 * decides whether the caller may change it (#1051).
 */
export interface ReExpressPayload {
  rel_type_uid?: Uid;
  rel_type_name?: string;
  lh_object_uid?: Uid;
  lh_object_name?: string;
  rh_object_uid?: Uid;
  rh_object_name?: string;
  lh_role_uid?: Uid | null;
  lh_role_name?: string | null;
  rh_role_uid?: Uid | null;
  rh_role_name?: string | null;
}

/**
 * Re-express a single fact by `fact_uid` (#832): change its `rel_type_name`,
 * optionally swapping lh/rh + roles for an inverse phrase. Refreshes the fact
 * currently shown in the panel; cross-tab / graph refresh is driven by the
 * `fact:updated` broadcast (which the initiating tab also receives).
 */
export const useFactReExpressMutation = (factUid: Uid | null) => {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async (payload: ReExpressPayload) => {
      if (!factUid) throw new Error("No fact selected");
      return portalWs.sendRequest(FactActions.UPDATE, {
        fact_uid: factUid,
        ...payload,
      });
    },
    onSuccess: () => {
      if (factUid) {
        queryClient.invalidateQueries({ queryKey: ["factDetails", factUid] });
      }
    },
    onError: (error) => {
      console.error("Failed to re-express fact:", error);
    },
  });

  return {
    reExpress: mutation.mutate,
    isReExpressing: mutation.isPending,
  };
};

/**
 * Subscribe to the `fact:updated` broadcast (#832) and patch the in-memory
 * `FactDataStore` so the 3D graph re-renders live (label + lh/rh direction),
 * plus invalidate the fact-detail caches so any open FactPanel re-fetches.
 * Mount once, high in the tree, inside the QueryClientProvider.
 */
export const useFactUpdatedSubscription = () => {
  const queryClient = useQueryClient();
  const { factDataStore } = useStores() as any;

  useEffect(() => {
    const handler = (payload?: { fact_uid?: Uid } & Record<string, any>) => {
      // payload is the full server fact row (Portal wraps it as { data }, the
      // socket layer unwraps message.payload || message.data before emitting).
      // UIDs arrive as text (#33); a number check here ignored every event.
      if (payload && isUid(payload.fact_uid)) {
        factDataStore?.reExpressFact(payload);
      }
      queryClient.invalidateQueries({ queryKey: ["factDetails"] });
    };

    portalWs.on(FactEvents.UPDATED, handler);
    return () => portalWs.off(FactEvents.UPDATED, handler);
  }, [queryClient, factDataStore]);
};
