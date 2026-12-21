import { AuthProvider, HttpError } from "react-admin";
import rootStore from "./stores/RootStore";
import { PORTAL_URL } from "./utils/portalUrl";
import { signInFailureOf } from "./signInFailure";

export const getAuthToken = () => {
  const token = localStorage.getItem("access_token");
  return token;
};

async function revokeOnServer(
  accessToken: string,
  refreshToken: string | null,
): Promise<void> {
  const response = await fetch(`${PORTAL_URL}/auth/logout`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(refreshToken ? { refresh_token: refreshToken } : {}),
  });
  if (response.ok) return;
  console.warn("Server-side logout failed", {
    status: response.status,
    error: await response.json().catch(() => null),
  });
}

async function closeSocket(): Promise<void> {
  const { portalWs } = await import("./socket");
  portalWs.close();
}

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
      const failure = signInFailureOf(
        response.status,
        await response.json().catch(() => null),
      );
      throw new HttpError(failure.message, failure.status, {
        message: failure.message,
      });
    }

    const result = await response.json();

    const { access_token, refresh_token, expires_in, user } = result;

    rootStore.authStore.setAuthenticated(true, user, access_token);
    rootStore.authStore.setTokens(access_token, refresh_token, expires_in);

    return Promise.resolve(result);
  },

  logout: async () => {
    const refreshToken = localStorage.getItem("refresh_token");
    const accessToken = localStorage.getItem("access_token");

    await closeSocket().catch(() => undefined);

    if (accessToken) {
      await revokeOnServer(accessToken, refreshToken).catch(() => undefined);
    }

    rootStore.clearSessionState();
    rootStore.authStore.clearAuth();
    return Promise.resolve();
  },

  checkError: async (error) => {
    const status = error.status;
    if (status === 401 || status === 403) {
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
