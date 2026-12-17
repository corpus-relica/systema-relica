import axios from "axios";
import { createEntityMetadataResolver } from "./api/entity-metadata";
import { getAuthToken } from "./authProvider";
import { setupAuthInterceptors } from "./utils/authFetch";
import { errorMessageOf } from "./utils/ErrorHandler";

const PortalAxiosInstance = axios.create({
  baseURL: import.meta.env.VITE_PORTAL_API_URL || "http://localhost:2204",
});

// Shared auth interceptors with automatic token refresh on 401
setupAuthInterceptors(PortalAxiosInstance);

export const resolveEntities =
  createEntityMetadataResolver(PortalAxiosInstance);

// Import canonical types from contracts
import type { SetupStatus } from "@relica/websocket-contracts";
export type { SetupStatus } from "@relica/websocket-contracts";
import {
  SETUP_STATUS_TIMEOUT_MS,
  setupStatusFailureOf,
  setupStatusOf,
} from "./api/setupStatus";
import type { Uid } from "@relica/types";

export interface AdminUserData {
  username: string;
  password: string;
  email?: string;
}

/**
 * Prism's setup status. Throws a SetupStatusFailure saying which side failed
 * (#1367): Portal unreachable, Prism failing behind Portal, or Portal itself.
 */
export const getSetupStatus = async (retries = 3): Promise<SetupStatus> => {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await PortalAxiosInstance.get(
        "/api/prism/setup/status",
        { timeout: SETUP_STATUS_TIMEOUT_MS },
      );
      return setupStatusOf(response.data);
    } catch (error) {
      console.error(
        `Setup status check failed (attempt ${attempt}/${retries}):`,
        error,
      );

      // If 401/403 and no token, try to get guest token first
      if (
        axios.isAxiosError(error) &&
        (error.response?.status === 401 || error.response?.status === 403) &&
        !getAuthToken()
      ) {
        try {
          const { access_token } = await getGuestToken();
          localStorage.setItem("access_token", access_token);
          // Retry the request with the guest token
          const response = await PortalAxiosInstance.get(
            "/api/prism/setup/status",
            { timeout: SETUP_STATUS_TIMEOUT_MS },
          );
          return setupStatusOf(response.data);
        } catch (guestError) {
          console.error("Failed to get guest token:", guestError);
          // Continue with normal retry logic
        }
      }

      if (attempt === retries) {
        throw setupStatusFailureOf(error);
      }

      // Exponential backoff: 1s, 2s, 4s
      await new Promise((resolve) =>
        setTimeout(resolve, Math.pow(2, attempt - 1) * 1000),
      );
    }
  }
  // Reached only when retries < 1: the loop never ran.
  throw new Error(
    `Failed to get setup status: no attempts (retries = ${retries})`,
  );
};

export const startSetup = async (
  retries = 2,
): Promise<{ success: boolean; message?: string; error?: string }> => {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await PortalAxiosInstance.post("/api/prism/setup/start");
      return response.data;
    } catch (error) {
      console.error(
        `Start setup failed (attempt ${attempt}/${retries}):`,
        error,
      );

      if (attempt === retries) {
        throw new Error(
          `Failed to start setup after ${retries} attempts: ${errorMessageOf(error)}`,
        );
      }

      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
  // Reached only when retries < 1: the loop never ran.
  throw new Error(`Failed to start setup: no attempts (retries = ${retries})`);
};

export const createAdminUser = async (
  userData: AdminUserData,
  retries = 2,
): Promise<{
  success: boolean;
  user?: any;
  message?: string;
  error?: string;
}> => {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await PortalAxiosInstance.post(
        "/api/prism/setup/create-admin-user",
        userData,
      );
      return response.data;
    } catch (error) {
      console.error(
        `Create admin user failed (attempt ${attempt}/${retries}):`,
        error,
      );

      if (attempt === retries) {
        throw new Error(
          `Failed to create admin user after ${retries} attempts: ${errorMessageOf(error)}`,
        );
      }

      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
  // Reached only when retries < 1: the loop never ran.
  throw new Error(
    `Failed to create admin user: no attempts (retries = ${retries})`,
  );
};

export const getGuestToken = async (
  retries = 3,
): Promise<{ access_token: string }> => {
  // Create a fresh axios instance without auth interceptor for guest token
  const guestAxios = axios.create({
    baseURL: import.meta.env.VITE_PORTAL_API_URL || "http://localhost:2204",
  });

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await guestAxios.post("/auth/guest");
      if (response.data.success === false) {
        throw new Error(`Guest token request failed: ${response.data.error}`);
      }
      return response.data;
    } catch (error) {
      console.error(
        `Get guest token failed (attempt ${attempt}/${retries}):`,
        error,
      );

      if (attempt === retries) {
        throw new Error(
          `Failed to get guest token after ${retries} attempts: ${errorMessageOf(error)}`,
        );
      }

      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
  // Reached only when retries < 1: the loop never ran.
  throw new Error(
    `Failed to get guest token: no attempts (retries = ${retries})`,
  );
};

export const checkAuthenticationStatus = async (): Promise<{
  authenticated: boolean;
  user?: any;
}> => {
  try {
    const response = await PortalAxiosInstance.get("/api/auth/status");
    return response.data;
  } catch (error) {
    return { authenticated: false };
  }
};

export const loadUserEnvironment = async (): Promise<any> => {
  try {
    console.log(`🔄 Loading user environment`);

    const response = await PortalAxiosInstance.get("/environment/retrieve", {
      timeout: 10000, // 10 second timeout
    });

    console.log(`✅ User environment loaded successfully:`, response.data);
    return response.data;
  } catch (error) {
    console.error(`❌ Failed to load user environment:`, error);
    throw new Error(
      `Failed to load user environment: ${errorMessageOf(error)}`,
    );
  }
};

export const resolveUIDs = async (uids: Uid[]): Promise<any> => {
  try {
    console.log(`🔄 Resolving UIDs: [${uids.join(", ")}]`);

    const response = await PortalAxiosInstance.get("/entities", {
      params: { uids: "[" + uids.join(",") + "]" },
      timeout: 10000, // 10 second timeout
    });

    console.log(`✅ UIDs resolved successfully:`, response.data);
    return response.data;
  } catch (error) {
    console.error("❌ Failed to resolve UIDs:", error);

    // Return empty array to allow app to continue
    console.warn("⚠️ Using empty UID resolution due to error");
    return [];
  }
};

// DEBUG: Reset entire system (databases, setup state, etc.) via Prism.
// A failed reset answers Prism's message as `error` and each failed step in
// `errors` (#1383).
export const resetSystemState = async (): Promise<{
  success: boolean;
  error?: string;
  errors?: string[];
}> => {
  try {
    const debugSecret = import.meta.env.VITE_DEBUG_SECRET;
    const response = await PortalAxiosInstance.post(
      "/api/prism/debug/reset-system",
      {},
      debugSecret ? { headers: { "x-debug-secret": debugSecret } } : undefined,
    );
    return response.data;
  } catch (error) {
    console.error("System reset failed:", error);
    throw new Error(`Failed to reset system: ${errorMessageOf(error)}`);
  }
};
