import { makeAutoObservable, runInAction } from "mobx";

interface User {
  id: string;
  username: string;
  fullName?: string;
  email?: string;
  avatar?: string;
  is_admin?: boolean;
}

class AuthStore {
  isAuthenticated = false;
  user: User | null = null;
  token: string | null = null;
  refreshToken: string | null = null;
  expiresAt: number | null = null;
  isLoading = false;
  error = "";

  constructor() {
    makeAutoObservable(this);
    this.loadFromStorage();
  }

  private loadFromStorage() {
    const token = localStorage.getItem("access_token");
    const refreshToken = localStorage.getItem("refresh_token");
    const userStr = localStorage.getItem("user");
    const expiresAtStr = localStorage.getItem("expires_at");

    if (token && userStr) {
      try {
        const user = JSON.parse(userStr);
        runInAction(() => {
          this.token = token;
          this.refreshToken = refreshToken;
          this.expiresAt = expiresAtStr ? parseInt(expiresAtStr, 10) : null;
          this.user = user;
          this.isAuthenticated = true;
        });
      } catch (error) {
        console.error("Failed to parse user from storage:", error);
        this.clearAuth();
      }
    }
  }

  setLoading(loading: boolean) {
    this.isLoading = loading;
  }

  setError(error: string) {
    this.error = error;
  }

  clearError() {
    this.error = "";
  }

  setAuthenticated(authenticated: boolean, user?: User, token?: string) {
    runInAction(() => {
      this.isAuthenticated = authenticated;
      if (user) this.user = user;
      if (token) this.token = token;

      if (authenticated && user && token) {
        localStorage.setItem("access_token", token);
        localStorage.setItem("user", JSON.stringify(user));
      }
    });
  }

  /**
   * Store both access and refresh tokens from login/refresh response.
   */
  setTokens(accessToken: string, refreshToken?: string, expiresIn?: number) {
    runInAction(() => {
      this.token = accessToken;
      if (refreshToken) this.refreshToken = refreshToken;
      if (expiresIn) {
        this.expiresAt = Date.now() + expiresIn * 1000;
      }
    });

    localStorage.setItem("access_token", accessToken);
    if (refreshToken) {
      localStorage.setItem("refresh_token", refreshToken);
    }
    if (expiresIn) {
      localStorage.setItem("expires_at", String(Date.now() + expiresIn * 1000));
    }
  }

  clearAuth() {
    runInAction(() => {
      this.isAuthenticated = false;
      this.user = null;
      this.token = null;
      this.refreshToken = null;
      this.expiresAt = null;
      this.error = "";
    });

    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("expires_at");
    localStorage.removeItem("user");
  }

  logout() {
    this.clearAuth();
  }

  get hasValidAuth() {
    return this.isAuthenticated && this.user && this.token;
  }

  get userDisplayName() {
    return this.user?.fullName || this.user?.username || "Unknown User";
  }

  // get user() {
  //   return this.user;
  // }

  get isAdmin() {
    return this.user?.is_admin || false;
  }

  get userId() {
    return this.user?.id || "";
  }
}

export default AuthStore;
