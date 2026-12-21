import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { HttpService } from "@nestjs/axios";
import { firstValueFrom, Observable } from "rxjs";
import { AxiosRequestConfig, AxiosResponse } from "axios";
import type { Uid } from "@relica/types";
import { uidsOf } from "../uids";
import { CLIENT_ADDRESS_HEADER } from "../client-address";

const DEFAULT_SIGN_IN_WAIT_SECONDS = 60;

export class SignInLimitedError extends Error {
  constructor(
    readonly retryAfterSeconds: number,
    message: string,
  ) {
    super(message);
    this.name = "SignInLimitedError";
  }
}

function signInLimitOf(response: {
  data?: { retryAfterSeconds?: unknown; message?: unknown };
  headers?: Record<string, unknown>;
}): SignInLimitedError {
  const stated = [
    response.data?.retryAfterSeconds,
    response.headers?.["retry-after"],
  ]
    .map(Number)
    .find((seconds) => Number.isFinite(seconds) && seconds > 0);
  const retryAfterSeconds = Math.ceil(stated ?? DEFAULT_SIGN_IN_WAIT_SECONDS);
  const message =
    typeof response.data?.message === "string"
      ? response.data.message
      : `Too many sign-in attempts. Try again in ${retryAfterSeconds} seconds.`;
  return new SignInLimitedError(retryAfterSeconds, message);
}

@Injectable()
export class ShutterRestClientService {
  private readonly logger = new Logger(ShutterRestClientService.name);
  private readonly baseUrl: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly httpService: HttpService,
  ) {
    const host = this.configService.get<string>("SHUTTER_HOST", "localhost");
    const port = this.configService.get<number>("SHUTTER_PORT", 3004);
    this.baseUrl = `http://${host}:${port}`;
  }

  async authenticate(
    username: string,
    password: string,
    clientAddress?: string,
  ): Promise<{
    access_token: string;
    refresh_token?: string;
    token_type: string;
    expires_in: number;
    user: any;
  }> {
    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/api/login`,
          { username, password },
          clientAddress
            ? { headers: { [CLIENT_ADDRESS_HEADER]: clientAddress } }
            : {},
        ),
      );
      return response.data;
    } catch (error) {
      if (error.response?.status === 429) {
        throw signInLimitOf(error.response);
      }
      this.logger.warn(
        `Shutter refused a sign-in: ${error.response?.status ?? error.code ?? "no answer"}`,
      );
      throw new Error("Authentication failed");
    }
  }

  async validateToken(token: string): Promise<{
    valid: boolean;
    user?: any;
    error?: string;
  }> {
    try {
      if (token.startsWith("srt_")) {
        return await this.validateApiToken(token);
      }

      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.post(`${this.baseUrl}/auth/validate`, {}, config),
      );
      return response.data;
    } catch (error) {
      if (error.response?.status === 401) {
        return { valid: false, error: "Invalid token" };
      }
      this.logger.error("Token validation failed", error);
      throw new Error("Token validation failed");
    }
  }

  async validateApiToken(token: string): Promise<{
    valid: boolean;
    user?: any;
    error?: string;
  }> {
    try {
      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/api/tokens/validate-token`,
          {},
          config,
        ),
      );

      if (response.data.valid) {
        return {
          valid: true,
          user: {
            userId: response.data.user_id,
            username: response.data.username,
            tokenType: "api",
            tokenId: response.data.token_id,
          },
        };
      }

      return { valid: false, error: "Invalid API token" };
    } catch (error) {
      if (error.response?.status === 401) {
        return { valid: false, error: "Invalid API token" };
      }
      this.logger.error("API token validation failed", error);
      throw new Error("API token validation failed");
    }
  }

  async getGuestToken(): Promise<{
    access_token: string;
    token_type: string;
  }> {
    try {
      const response = await firstValueFrom(
        this.httpService.post(`${this.baseUrl}/api/guest-auth`, {}),
      );
      return response.data;
    } catch (error) {
      this.logger.error("Guest token request failed", error);
      throw new Error("Guest token request failed");
    }
  }

  async refreshToken(refreshToken: string): Promise<any> {
    try {
      const response = await firstValueFrom(
        this.httpService.post(`${this.baseUrl}/auth/refresh`, {
          refresh_token: refreshToken,
        }),
      );
      return response.data;
    } catch (error) {
      if (error.response?.status === 401) {
        throw new Error(
          error.response.data?.message || "Invalid refresh token",
        );
      }
      this.logger.error("Token refresh failed", error);
      throw new Error("Token refresh failed");
    }
  }

  async mintScopedToken(payload: {
    sub: string;
    userId: number;
    username?: string;
    email: string;
    admin: boolean;
    defaultCollectionId: Uid | null;
    visibleCollections: Uid[];
    environmentId?: string;
    personUid?: Uid;
  }): Promise<{ access_token: string }> {
    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/auth/mint-scoped-token`,
          payload,
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error("Failed to mint scoped token", error);
      throw new Error("Failed to mint scoped token");
    }
  }

  async logout(accessToken: string, refreshToken?: string): Promise<any> {
    try {
      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.post(
          `${this.baseUrl}/auth/logout`,
          { refresh_token: refreshToken },
          config,
        ),
      );
      return response.data;
    } catch (error) {
      this.logger.error("Logout failed", error);
      throw new Error("Logout failed");
    }
  }

  async getCurrentUser(token: string): Promise<any> {
    try {
      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.get(`${this.baseUrl}/auth/profile`, config),
      );
      return response.data;
    } catch (error) {
      this.logger.error("Failed to get current user", error);
      throw new Error("Failed to get current user");
    }
  }

  async createUser(
    userData: {
      email: string;
      username: string;
      password: string;
      first_name: string;
      last_name: string;
      is_admin?: boolean;
    },
    adminToken: string,
  ): Promise<any> {
    try {
      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.post(`${this.baseUrl}/api/users`, userData, config),
      );
      return response.data;
    } catch (error) {
      this.logger.error("Failed to create user", error);
      throw new Error("Failed to create user");
    }
  }

  async deleteUser(id: number, adminToken: string): Promise<any> {
    try {
      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.delete(`${this.baseUrl}/api/users/${id}`, config),
      );
      return response.data;
    } catch (error) {
      this.logger.error("Failed to delete user", error);
      throw new Error("Failed to delete user");
    }
  }

  async getUserSettings(token: string): Promise<{
    default_collection_id: Uid | null;
    active_environment_id: string | null;
    person_uid: Uid | null;
    owned_collection_ids?: Uid[];
  }> {
    try {
      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.get(`${this.baseUrl}/api/user-settings`, config),
      );
      return response.data;
    } catch (error) {
      this.logger.error("Failed to get user settings", error);
      return {
        default_collection_id: null,
        active_environment_id: null,
        person_uid: null,
        owned_collection_ids: [],
      };
    }
  }

  async updateUserSettings(
    token: string,
    settings: {
      default_collection_id?: Uid | null;
      active_environment_id?: string;
    },
  ): Promise<{
    default_collection_id: Uid | null;
    active_environment_id: string | null;
  }> {
    try {
      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.put(
          `${this.baseUrl}/api/user-settings`,
          settings,
          config,
        ),
      );

      return (
        response.data?.settings || {
          default_collection_id: null,
          active_environment_id: null,
        }
      );
    } catch (error) {
      this.logger.error("Failed to update user settings", error);
      throw new Error("Failed to update user settings");
    }
  }

  createApiToken(jwt: string, name: unknown): Promise<unknown> {
    return this.relay(
      this.httpService.post(
        `${this.baseUrl}/api/tokens/create`,
        { name },
        bearer(jwt),
      ),
    );
  }

  listApiTokens(jwt: string): Promise<unknown> {
    return this.relay(
      this.httpService.get(`${this.baseUrl}/api/tokens`, bearer(jwt)),
    );
  }

  revokeApiToken(jwt: string, tokenId: number): Promise<unknown> {
    return this.relay(
      this.httpService.delete(
        `${this.baseUrl}/api/tokens/${tokenId}`,
        bearer(jwt),
      ),
    );
  }

  userSettingsOf(jwt: string): Promise<unknown> {
    return this.relay(
      this.httpService.get(`${this.baseUrl}/api/user-settings`, bearer(jwt)),
    );
  }

  putUserSettings(
    jwt: string,
    settings: {
      default_collection_id?: unknown;
      active_environment_id?: unknown;
    },
  ): Promise<unknown> {
    return this.relay(
      this.httpService.put(
        `${this.baseUrl}/api/user-settings`,
        settings,
        bearer(jwt),
      ),
    );
  }

  /**
   * Record that a user owns a collection (#1288). Shutter's internal route,
   * open only to loopback callers: Portal decides when, never a client.
   * Returns the user's owned collections afterwards.
   */
  async addCollectionOwner(userId: number, collectionUid: Uid): Promise<Uid[]> {
    const response = await firstValueFrom(
      this.httpService.post(`${this.baseUrl}/api/internal/collection-owners`, {
        user_id: userId,
        collection_uid: collectionUid,
      }),
    );
    return uidsOf(response.data?.owned_collection_ids);
  }

  /** Forget that a user owns a collection, after it is deleted (#1288). */
  async removeCollectionOwner(
    userId: number,
    collectionUid: Uid,
  ): Promise<Uid[]> {
    const response = await firstValueFrom(
      this.httpService.delete(
        `${this.baseUrl}/api/internal/collection-owners/${userId}/${encodeURIComponent(collectionUid)}`,
      ),
    );
    return uidsOf(response.data?.owned_collection_ids);
  }

  async listUsers(adminToken: string): Promise<any> {
    try {
      const config: AxiosRequestConfig = {
        headers: {
          Authorization: `Bearer ${adminToken}`,
        },
      };
      const response = await firstValueFrom(
        this.httpService.get(`${this.baseUrl}/api/users`, config),
      );
      return response.data;
    } catch (error) {
      this.logger.error("Failed to list users", error);
      throw new Error("Failed to list users");
    }
  }

  private async relay<T>(request: Observable<AxiosResponse<T>>): Promise<T> {
    try {
      return (await firstValueFrom(request)).data;
    } catch (error) {
      const status = error?.response?.status;
      if (typeof status === "number") {
        throw new HttpException(
          error.response.data ?? error.response.statusText,
          status,
        );
      }
      this.logger.error("Shutter didn't answer", error);
      throw new BadGatewayException("Shutter didn't answer");
    }
  }
}

function bearer(jwt: string): AxiosRequestConfig {
  return { headers: { Authorization: `Bearer ${jwt}` } };
}
