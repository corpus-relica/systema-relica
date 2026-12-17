import { useQuery } from "@tanstack/react-query";
import { ClarityActions } from "@relica/websocket-contracts";
import { SemanticModel } from "@relica/clarity2/src/types/semantic-models";
import type { Uid } from "@relica/types";
// TODO: Import clarity socket client when available

/**
 * Hook to fetch entity details using Clarity2's semantic model API
 * This will be used by entity panels to get rich semantic data
 */
export const useEntityDetails = (uid: Uid | null) => {
  return useQuery({
    queryKey: ["entityDetails", uid],
    queryFn: async (): Promise<SemanticModel | null> => {
      if (!uid) return null;

      // TODO: Replace with actual Clarity2 socket call
      // const response = await claritySocket.send(ClarityActions.MODEL_GET, { uid });
      // return response.model;

      // Placeholder - returns null for now
      console.log(
        `useEntityDetails: Would fetch semantic model for UID ${uid}`,
      );
      return null;
    },
    enabled: !!uid,
  });
};

/**
 * Hook to fetch multiple entity details in batch
 * Used by multi-entity panels
 */
export const useEntityDetailsBatch = (uids: Uid[]) => {
  return useQuery({
    queryKey: ["entityDetailsBatch", uids],
    queryFn: async (): Promise<SemanticModel[]> => {
      if (uids.length === 0) return [];

      // TODO: Replace with actual Clarity2 socket call
      // const response = await claritySocket.send(ClarityActions.MODEL_GET_BATCH, { uids });
      // return response.models;

      // Placeholder - returns empty array for now
      console.log(
        `useEntityDetailsBatch: Would fetch semantic models for UIDs [${uids.join(", ")}]`,
      );
      return [];
    },
    enabled: uids.length > 0,
  });
};
