import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { setupAuthInterceptors } from "../../../utils/authFetch";
import type { Uid } from "@relica/types";

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_RELICA_API_URL,
});
setupAuthInterceptors(axiosInstance);

export interface RelationInstancesResult {
  facts: any[];
  totalCount: number;
}

// #948: facts USING the relation kind as predicate (rel_type_uid-anchored),
// distinct from useEntityFacts (facts ABOUT the entity, lh/rh-anchored).
export const useRelationInstances = (
  relationUid: Uid | null,
  options: { includeCone: boolean; page: number; pageSize: number },
) => {
  const { includeCone, page, pageSize } = options;

  return useQuery<RelationInstancesResult>({
    queryKey: ["relationInstances", relationUid, includeCone, page, pageSize],
    queryFn: async () => {
      if (!relationUid) return { facts: [], totalCount: 0 };

      const response = await axiosInstance.get("/fact/relation-instances", {
        params: {
          uid: relationUid,
          includeCone,
          page,
          pageSize,
        },
      });

      if (response.data?.success && Array.isArray(response.data.facts)) {
        return {
          facts: response.data.facts,
          totalCount: response.data.totalCount ?? 0,
        };
      }

      return { facts: [], totalCount: 0 };
    },
    enabled: !!relationUid,
  });
};
