import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { setupAuthInterceptors } from "../../../utils/authFetch";
import type { Uid } from "@relica/types";

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_RELICA_API_URL,
});
setupAuthInterceptors(axiosInstance);

export interface RequiredRole {
  uid: Uid;
  name: string;
  definedOn: number;
}

export interface RequiredRolesResult {
  role1: RequiredRole | null;
  role2: RequiredRole | null;
}

// #949: the relation kind's effective required role-1/role-2 (#841 closest-first
// walk up the 1146 hierarchy). Unscoped ontological data — 2850 itself declares
// relator/related, so the result is effectively never empty for real relations.
export const useRequiredRoles = (relationUid: Uid | null) => {
  return useQuery<RequiredRolesResult>({
    queryKey: ["requiredRoles", relationUid],
    queryFn: async () => {
      if (!relationUid) return { role1: null, role2: null };

      const response = await axiosInstance.get("/fact/required-roles", {
        params: { uid: relationUid },
      });

      if (response.data?.success) {
        return {
          role1: response.data.role1 ?? null,
          role2: response.data.role2 ?? null,
        };
      }

      return { role1: null, role2: null };
    },
    enabled: !!relationUid,
  });
};
