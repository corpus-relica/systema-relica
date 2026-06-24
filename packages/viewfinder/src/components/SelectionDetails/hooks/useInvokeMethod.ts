import { useMutation, useQueryClient } from "@tanstack/react-query";
import { portalWs } from "../../../socket";
import { MethodActions } from "@relica/websocket-contracts";

interface InvokeMethodParams {
  entityUid: number;
  methodName: string;
  params?: Record<string, unknown>;
}

interface InvokeMethodResult {
  createdFacts?: number[];
  deletedFacts?: number[];
  entityUid?: number;
  returnMap?: Record<string, number | number[]>;
}

export const useInvokeMethod = () => {
  const queryClient = useQueryClient();

  return useMutation<InvokeMethodResult, Error, InvokeMethodParams>({
    mutationFn: async ({ entityUid, methodName, params }) => {
      return await portalWs.sendRequest(MethodActions.INVOKE, {
        entityUid,
        methodName,
        params,
      });
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["entityFacts", variables.entityUid],
      });
      queryClient.invalidateQueries({
        queryKey: ["entityDetails", variables.entityUid],
      });
    },
  });
};
