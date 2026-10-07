import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { setupAuthInterceptors } from "../../utils/authFetch";
import type {
  DryRunValidation,
  MethodDefinitionRecord,
  ParamDef,
  MethodReturnEntry,
} from "@relica/websocket-contracts";

const api = axios.create({
  baseURL: import.meta.env.VITE_PORTAL_API_URL || "http://localhost:2204",
});
setupAuthInterceptors(api);

export const useAllMethods = () => {
  return useQuery<MethodDefinitionRecord[]>({
    queryKey: ["allMethods"],
    queryFn: async () => {
      const response = await api.get("/method/all");
      return response.data?.data?.methods ?? [];
    },
  });
};

interface DefineMethodParams {
  name: string;
  kindUid: number;
  params: ParamDef[];
  dsl: string;
  returns?: MethodReturnEntry[];
  description?: string;
  isStatic?: boolean;
}

export const useDefineMethod = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: DefineMethodParams) => {
      const response = await api.post("/method/define", body);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["allMethods"] });
    },
  });
};

interface UpdateMethodParams {
  uid: number;
  dsl?: string;
  params?: ParamDef[];
  returns?: MethodReturnEntry[];
  description?: string;
}

export const useUpdateMethod = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ uid, ...body }: UpdateMethodParams) => {
      const response = await api.patch(`/method/${uid}`, body);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["allMethods"] });
    },
  });
};

export const useDeleteMethod = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (uid: number) => {
      const response = await api.delete(`/method/${uid}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["allMethods"] });
    },
  });
};

interface DryRunParams {
  entityUid: number;
  methodName: string;
  params?: Record<string, unknown>;
  dsl?: string;
}

interface DryRunResult {
  wouldCreate: Record<string, unknown>[];
  wouldDelete: Record<string, unknown>[];
  returnMap?: Record<string, unknown>;
  /** What Submit would say about wouldCreate (#1265). */
  validation?: DryRunValidation;
}

export const useDryRunMethod = () => {
  return useMutation<DryRunResult, Error, DryRunParams>({
    mutationFn: async (body) => {
      const response = await api.post("/method/dry-run", body);
      return response.data?.data ?? response.data;
    },
  });
};

interface InvokeParams {
  entityUid: number;
  methodName: string;
  params?: Record<string, unknown>;
}

export interface InvokeResult {
  // Raw ResolvedResult from the invoke path — NOT wrapped in {success, data}
  // like dry-run. Either type 'resolved' (entities/facts/returnMap/raw) or
  // 'passthrough' (raw only); createdFactRows is hydrated on both.
  type?: "resolved" | "passthrough";
  returnMap?: Record<string, unknown>;
  raw?: {
    returnMap?: Record<string, unknown>;
    createdFacts?: number[];
    deletedFacts?: number[];
  };
  createdFactRows: Record<string, unknown>[];
}

export const useInvokeMethod = () => {
  return useMutation<InvokeResult, Error, InvokeParams>({
    mutationFn: async (body) => {
      const response = await api.post("/method/invoke", body);
      return response.data;
    },
  });
};
