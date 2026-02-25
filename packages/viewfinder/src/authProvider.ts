import { AuthProvider, HttpError } from "react-admin";
import rootStore from "./stores/RootStore";

const PORTAL_URL =
  import.meta.env.VITE_PORTAL_API_URL || "http://localhost:2204";

export const getAuthToken = () => {
  const token = localStorage.getItem("access_token");
  return token;
};

/**
 * Enhanced authProvider with refresh token support and setup wizard integration
 */
export const authProvider: AuthProvider = {
  login: async ({ username, password }) => {
    const response = await fetch(`${PORTAL_URL}/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ username, password }),
    });

    if (!response.ok) {
      throw new HttpError("Unauthorized", 401, {
        message: "Invalid username or password",
      });
    }

    const result = await response.json();

    const { access_token, refresh_token, expires_in, user } = result;

    // Store tokens via AuthStore (handles localStorage + observables)
    rootStore.authStore.setAuthenticated(true, user, access_token);
    rootStore.authStore.setTokens(access_token, refresh_token, expires_in);

    return Promise.resolve(result);
  },

  logout: async () => {
    const refreshToken = localStorage.getItem("refresh_token");
    const accessToken = localStorage.getItem("access_token");

    // Disconnect WebSocket before clearing auth to prevent stale reconnects
    try {
      const { portalWs } = await import("./socket");
      portalWs.close();
    } catch {
      // socket module may not be loaded
    }

    // Attempt server-side logout when we have an access token.
    // refresh_token is optional; backend will revoke all sessions when omitted.
    if (accessToken) {
      try {
        const response = await fetch(`${PORTAL_URL}/auth/logout`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(
            refreshToken ? { refresh_token: refreshToken } : {},
          ),
        });

        if (!response.ok) {
          let errorBody: unknown = null;
          try {
            errorBody = await response.json();
          } catch {
            // ignore parse failures; status is still useful
          }
          console.warn("Server-side logout failed", {
            status: response.status,
            error: errorBody,
          });
        }
      } catch {
        // Best-effort; continue with local cleanup regardless
      }
    }

    rootStore.clearSessionState();
    rootStore.authStore.clearAuth();
    return Promise.resolve();
  },

  checkError: async (error) => {
    const status = error.status;
    if (status === 401 || status === 403) {
      // The shared authFetch/interceptors already handle 401 refresh.
      // If we still get a 401 here, the refresh also failed — redirect to login.
      rootStore.clearSessionState();
      rootStore.authStore.clearAuth();
      return Promise.reject();
    }
    return Promise.resolve();
  },

  checkAuth: async () => {
    const accessToken = localStorage.getItem("access_token");
    if (!accessToken) {
      return Promise.reject();
    }
    return Promise.resolve();
  },

  getPermissions: () => {
    return Promise.resolve(undefined);
  },

  getIdentity: () => {
    const accessToken = localStorage.getItem("access_token");
    const userStr = localStorage.getItem("user");

    if (!accessToken || !userStr) {
      return Promise.reject();
    }

    try {
      const user = JSON.parse(userStr);
      return Promise.resolve({
        id: user.id || user.username,
        fullName: user.fullName || user.username,
        avatar: user.avatar,
      });
    } catch (error) {
      return Promise.reject();
    }
  },
};

export default authProvider;
