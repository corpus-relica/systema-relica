import { useQuery } from "@tanstack/react-query";
import { portalWs } from "../../../socket";
import { MethodActions, type MethodInfo } from "@relica/websocket-contracts";

export const useEntityMethods = (entityUid: number | null) => {
  return useQuery({
    queryKey: ["entityMethods", entityUid],
    queryFn: async (): Promise<MethodInfo[]> => {
      if (!entityUid) return [];

      const result = await portalWs.sendRequest(MethodActions.LIST, {
        entityUid: Number(entityUid),
      });

      if (Array.isArray(result)) {
        return result;
      }

      if (result?.methods && Array.isArray(result.methods)) {
        return result.methods;
      }

      return [];
    },
    enabled: !!entityUid,
  });
};
