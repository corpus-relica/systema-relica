import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import type { Uid } from "@relica/types";
import { setupAuthInterceptors } from "../../utils/authFetch";
import { pathUid } from "../../utils/pathUid";
import type {
  DryRunValidation,
  MethodAuthorPreview,
  MethodAuthorResult,
  MethodDefinitionRecord,
  MethodDefineInput,
  MethodUpdateInput,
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

// Method authoring (#1327): every define, update and remove is previewed
// first (every check, nothing written), then sent with the preview's key.
// Portal answers both as `{success, data}`; a refused write is data.

/** The method list changes only when a write may have landed. */
const refreshAfter = (
  queryClient: ReturnType<typeof useQueryClient>,
  result: MethodAuthorResult,
) => {
  if (result.outcome !== "refused") {
    queryClient.invalidateQueries({ queryKey: ["allMethods"] });
  }
};

export const usePreviewDefineMethod = () =>
  useMutation<MethodAuthorPreview, Error, MethodDefineInput>({
    mutationFn: async (body) =>
      (await api.post("/method/preview-define", body)).data.data,
  });

export const useDefineMethod = () => {
  const queryClient = useQueryClient();
  return useMutation<
    MethodAuthorResult,
    Error,
    MethodDefineInput & { key: string }
  >({
    mutationFn: async (body) =>
      (await api.post("/method/define", body)).data.data,
    onSuccess: (result) => refreshAfter(queryClient, result),
  });
};

type UpdateParams = MethodUpdateInput & { uid: Uid };

export const usePreviewUpdateMethod = () =>
  useMutation<MethodAuthorPreview, Error, UpdateParams>({
    mutationFn: async ({ uid, ...body }) =>
      (await api.post(`/method/${pathUid(uid)}/preview-update`, body)).data
        .data,
  });

export const useUpdateMethod = () => {
  const queryClient = useQueryClient();
  return useMutation<MethodAuthorResult, Error, UpdateParams & { key: string }>(
    {
      mutationFn: async ({ uid, ...body }) =>
        (await api.patch(`/method/${pathUid(uid)}`, body)).data.data,
      onSuccess: (result) => refreshAfter(queryClient, result),
    },
  );
};

export const usePreviewRemoveMethod = () =>
  useMutation<MethodAuthorPreview, Error, Uid>({
    mutationFn: async (uid) =>
      (await api.post(`/method/${pathUid(uid)}/preview-remove`)).data.data,
  });

export const useDeleteMethod = () => {
  const queryClient = useQueryClient();
  return useMutation<MethodAuthorResult, Error, { uid: Uid; key: string }>({
    mutationFn: async ({ uid, key }) =>
      (await api.delete(`/method/${pathUid(uid)}`, { params: { key } })).data
        .data,
    onSuccess: (result) => refreshAfter(queryClient, result),
  });
};

interface DryRunParams {
  entityUid: Uid;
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
  entityUid: Uid;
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
    createdFacts?: Uid[];
    deletedFacts?: Uid[];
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
