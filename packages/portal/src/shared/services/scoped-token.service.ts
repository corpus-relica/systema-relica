import { ForbiddenException, Injectable, Logger } from "@nestjs/common";
import { CollectionScopeService } from "./collection-scope.service";
import { ApertureWebSocketClientService } from "./aperture-websocket-client.service";
import { ShutterRestClientService } from "./shutter-rest-client.service";
import type { Uid } from "@relica/types";

export interface ShutterAuthResponse {
  access_token: string;
  refresh_token?: string;
  token_type: string;
  expires_in: number;
  user: {
    id: number;
    username?: string;
    email: string;
    is_admin: boolean;
  };
}

export interface EnrichedAuthResponse extends ShutterAuthResponse {
  access_token: string; // replaced with Shutter-minted enriched JWT
  environmentId?: string;
  defaultCollectionId: Uid | null;
  visibleCollections: Uid[];
}

export interface EnrichAuthResponseOptions {
  forcedEnvironmentId?: string;
  persistActiveEnvironment?: boolean;
}

@Injectable()
export class ScopedTokenService {
  private readonly logger = new Logger(ScopedTokenService.name);

  constructor(
    private readonly collectionScopeService: CollectionScopeService,
    private readonly apertureClient: ApertureWebSocketClientService,
    private readonly shutterClient: ShutterRestClientService,
  ) {}

  async enrichAuthResponse(
    shutterResponse: ShutterAuthResponse,
    options: EnrichAuthResponseOptions = {},
  ): Promise<EnrichedAuthResponse> {
    const { access_token, user } = shutterResponse;

    // Resolve scope claims server-side
    let visibleCollections: Uid[] = [];
    let defaultCollectionId: Uid | null = null;
    let environmentId: string | undefined;
    let preferredEnvironmentId: string | null = null;
    let personUid: Uid | null = null;

    // 1. Resolve collection scope via CollectionScopeService
    try {
      const scope =
        await this.collectionScopeService.resolveForJwt(access_token);
      visibleCollections = scope.visibleCollections;
      defaultCollectionId = scope.defaultCollectionId;
      preferredEnvironmentId = scope.activeEnvironmentId;
      personUid = scope.personUid ?? null;
    } catch (error) {
      this.logger.warn(
        `Collection scope resolution failed for user ${user.id}, ` +
          `falling back to empty scope: ${error.message}`,
      );
    }

    // 2. Resolve environment via explicit switch target, persisted preference, or fallback default
    if (options.forcedEnvironmentId) {
      try {
        const env = await this.apertureClient.getEnvironment(
          user.id,
          options.forcedEnvironmentId,
        );
        environmentId = env?.uid ?? env?.id;
      } catch (error) {
        throw new ForbiddenException("Environment access denied");
      }
    } else if (preferredEnvironmentId) {
      try {
        const env = await this.apertureClient.getEnvironment(
          user.id,
          preferredEnvironmentId,
        );
        environmentId = env?.uid ?? env?.id ?? preferredEnvironmentId;
      } catch (error) {
        this.logger.warn(
          `Persisted active environment ${preferredEnvironmentId} invalid for user ${user.id}; ` +
            `falling back to default environment`,
        );
      }
    }

    if (!environmentId) {
      try {
        const env = await this.apertureClient.getEnvironment(user.id);
        environmentId = env?.uid ?? env?.id;
      } catch (error) {
        this.logger.warn(
          `Environment resolution failed for user ${user.id}: ${error.message}`,
        );
      }
    }

    // 3. Enforce invariant: defaultCollectionId must be in visibleCollections
    if (
      defaultCollectionId != null &&
      !visibleCollections.includes(defaultCollectionId)
    ) {
      this.logger.warn(
        `defaultCollectionId ${defaultCollectionId} not in visibleCollections ` +
          `[${visibleCollections.join(", ")}] for user ${user.id}; clearing default`,
      );
      defaultCollectionId = null;
    }

    // 4. Delegate enriched JWT signing to Shutter (sole token authority)
    const mintPayload: {
      sub: string;
      userId: number;
      username?: string;
      email: string;
      admin: boolean;
      defaultCollectionId: Uid | null;
      visibleCollections: Uid[];
      environmentId?: string;
      personUid?: Uid;
    } = {
      sub: user.id.toString(),
      userId: user.id,
      email: user.email,
      admin: user.is_admin ?? false,
      defaultCollectionId,
      visibleCollections,
    };

    // The author stamped on the caller's facts (#1102).
    if (user.username) {
      mintPayload.username = user.username;
    }

    if (environmentId != null) {
      mintPayload.environmentId = environmentId;
    }

    if (personUid != null) {
      mintPayload.personUid = personUid;
    }

    const { access_token: enrichedToken } =
      await this.shutterClient.mintScopedToken(mintPayload);

    if (environmentId && options.persistActiveEnvironment !== false) {
      try {
        await this.shutterClient.updateUserSettings(access_token, {
          active_environment_id: environmentId,
        });
      } catch (error) {
        this.logger.warn(
          `Failed to persist active environment for user ${user.id}: ${error.message}`,
        );
      }
    }

    return {
      ...shutterResponse,
      access_token: enrichedToken,
      environmentId,
      defaultCollectionId,
      visibleCollections,
    };
  }
}
