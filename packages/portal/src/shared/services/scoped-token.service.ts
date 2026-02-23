import { Injectable, Logger } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { CollectionScopeService } from "./collection-scope.service";
import { ApertureWebSocketClientService } from "./aperture-websocket-client.service";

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
  access_token: string; // replaced with Portal-minted enriched JWT
}

@Injectable()
export class ScopedTokenService {
  private readonly logger = new Logger(ScopedTokenService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly collectionScopeService: CollectionScopeService,
    private readonly apertureClient: ApertureWebSocketClientService,
  ) {}

  async enrichAuthResponse(
    shutterResponse: ShutterAuthResponse,
  ): Promise<EnrichedAuthResponse> {
    const { access_token, user } = shutterResponse;

    // Resolve scope claims server-side
    let visibleCollections: number[] = [];
    let defaultCollectionId: number | null = null;
    let environmentId: string | undefined;

    // 1. Resolve collection scope via CollectionScopeService
    try {
      const scope =
        await this.collectionScopeService.resolveForJwt(access_token);
      visibleCollections = scope.visibleCollections;
      defaultCollectionId = scope.defaultCollectionId;
    } catch (error) {
      this.logger.warn(
        `Collection scope resolution failed for user ${user.id}, ` +
          `falling back to empty scope: ${error.message}`,
      );
    }

    // 2. Resolve environment via Aperture
    try {
      const env = await this.apertureClient.getEnvironment(user.id);
      environmentId = env?.uid ?? env?.id;
    } catch (error) {
      this.logger.warn(
        `Environment resolution failed for user ${user.id}: ${error.message}`,
      );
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

    // 4. Mint enriched JWT with scope claims
    const enrichedPayload: Record<string, unknown> = {
      sub: user.id.toString(),
      userId: user.id,
      email: user.email,
      admin: user.is_admin ?? false,
      defaultCollectionId,
      visibleCollections,
    };

    if (environmentId != null) {
      enrichedPayload.environmentId = environmentId;
    }

    const enrichedToken = await this.jwtService.signAsync(enrichedPayload);

    return {
      ...shutterResponse,
      access_token: enrichedToken,
    };
  }
}
