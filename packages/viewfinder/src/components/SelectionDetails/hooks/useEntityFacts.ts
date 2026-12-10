import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { setupAuthInterceptors } from "../../../utils/authFetch";
import type { Uid } from "@relica/types";

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_RELICA_API_URL,
});
setupAuthInterceptors(axiosInstance);

export const useEntityFacts = (entityUid: Uid | null) => {
  return useQuery({
    queryKey: ["entityFacts", entityUid],
    queryFn: async () => {
      if (!entityUid) return [];

      const response = await axiosInstance.get("/fact/all-related", {
        params: { uid: entityUid },
      });

      if (response.data?.success && Array.isArray(response.data.facts)) {
        return response.data.facts;
      }

      return [];
    },
    enabled: !!entityUid,
  });
};
