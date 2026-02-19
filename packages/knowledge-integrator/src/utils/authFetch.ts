/**
 * Shared authenticated HTTP client with automatic token refresh.
 *
 * Provides:
 * - `authFetch(url, options)` — drop-in fetch replacement with auth + refresh
 * - `setupAuthInterceptors(axiosInstance)` — adds auth interceptors to an Axios instance
 *
 * On 401 responses, automatically attempts a token refresh via Portal's
 * POST /auth/refresh endpoint and retries the original request. Uses a
 * mutex to prevent concurrent refresh attempts from multiple requests.
 *
 * Guest sessions (no refresh_token in storage) skip refresh and go
 * straight to login redirect.
 */
import type { AxiosInstance } from "axios";

const PORTAL_URL = import.meta.env.VITE_PORTAL_API_URL || "http://localhost:2204";

// Mutex to prevent concurrent refresh attempts
let refreshPromise: Promise<boolean> | null = null;

/**
 * Attempt to refresh tokens using the stored refresh_token.
 * Returns true if refresh succeeded, false otherwise.
 */
async function doRefresh(): Promise<boolean> {
  const refreshToken = localStorage.getItem("refresh_token");
  if (!refreshToken) {
    return false;
  }

  try {
    const response = await fetch(`${PORTAL_URL}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (!response.ok) {
      return false;
    }

    const data = await response.json();
    if (data.access_token) {
      localStorage.setItem("access_token", data.access_token);
      if (data.refresh_token) {
        localStorage.setItem("refresh_token", data.refresh_token);
      }

      // Sync MobX authStore so reactive components pick up the new token
      try {
        const { default: rootStore } = await import("../stores/RootStore");
        rootStore.authStore.setTokens(data.access_token, data.refresh_token);
      } catch {
        // store module may not be loaded yet
      }

      // Notify WebSocket client of new token (if available)
      try {
        const { portalWs } = await import("../socket");
        portalWs.updateJwtToken(data.access_token);
      } catch {
        // socket module may not be loaded yet
      }

      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Mutex-protected refresh: only one refresh request runs at a time.
 */
async function refreshTokens(): Promise<boolean> {
  if (refreshPromise) {
    return refreshPromise;
  }
  refreshPromise = doRefresh().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

/**
 * Clear auth state and redirect to login.
 */
function clearAuthAndRedirect() {
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  localStorage.removeItem("user");
  if (!window.location.hash.includes("/login")) {
    window.location.href = "/#/login";
  }
}

/**
 * Authenticated fetch wrapper with automatic token refresh on 401.
 *
 * Usage: `authFetch(url, options)` — same signature as native fetch.
 * Automatically attaches Bearer token from localStorage.
 * On 401, attempts refresh and retries once. On refresh failure,
 * clears auth and redirects to login.
 */
export async function authFetch(
  url: string,
  options: RequestInit = {},
): Promise<Response> {
  const token = localStorage.getItem("access_token");

  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(url, { ...options, headers });

  if (response.status === 401) {
    const refreshed = await refreshTokens();
    if (refreshed) {
      // Retry with new token
      const newToken = localStorage.getItem("access_token");
      headers.set("Authorization", `Bearer ${newToken}`);
      return fetch(url, { ...options, headers });
    }
    clearAuthAndRedirect();
  }

  return response;
}

/**
 * Setup auth interceptors on an Axios instance.
 *
 * - Request interceptor: attaches Bearer token from localStorage
 * - Response interceptor: on 401, attempts refresh and retries once
 */
export function setupAuthInterceptors(instance: AxiosInstance): void {
  // Request: attach token
  instance.interceptors.request.use((config) => {
    const token = localStorage.getItem("access_token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  // Response: handle 401 with refresh
  instance.interceptors.response.use(
    (response) => response,
    async (error) => {
      const originalRequest = error.config;

      if (error.response?.status === 401 && !originalRequest._retried) {
        originalRequest._retried = true;

        const refreshed = await refreshTokens();
        if (refreshed) {
          const newToken = localStorage.getItem("access_token");
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
          return instance.request(originalRequest);
        }

        clearAuthAndRedirect();
      }

      return Promise.reject(error);
    },
  );
}
