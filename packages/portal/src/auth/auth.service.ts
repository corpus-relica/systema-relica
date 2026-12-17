import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import {
  ScopedTokenService,
  ShutterAuthResponse,
} from "../shared/services/scoped-token.service";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";

@Injectable()
export class AuthService {
  constructor(
    private readonly shutterClient: ShutterRestClientService,
    private readonly scopedTokenService: ScopedTokenService,
  ) {}

  async authenticate(username: string, password: string) {
    const result = await this.shutterClient.authenticate(username, password);
    return this.scopedTokenService.enrichAuthResponse(result);
  }

  async getGuestToken() {
    return this.shutterClient.getGuestToken();
  }

  async validateToken(token: string) {
    return this.shutterClient.validateToken(token);
  }

  async refreshToken(refreshToken: string) {
    const result = await this.shutterClient.refreshToken(refreshToken);
    return this.scopedTokenService.enrichAuthResponse(result);
  }

  async switchEnvironment(
    accessToken: string,
    environmentId: string,
    refreshToken?: string,
  ) {
    if (!environmentId?.trim()) {
      throw new BadRequestException("environmentId is required");
    }

    if (refreshToken) {
      const refreshed = await this.shutterClient.refreshToken(refreshToken);
      return this.scopedTokenService.enrichAuthResponse(refreshed, {
        forcedEnvironmentId: environmentId,
      });
    }

    const validationResult =
      await this.shutterClient.validateToken(accessToken);
    if (!validationResult.valid || !validationResult.user) {
      throw new UnauthorizedException("Invalid token");
    }

    const userId = Number(validationResult.user.userId);
    if (!Number.isFinite(userId)) {
      throw new UnauthorizedException("Invalid token payload");
    }

    const exp = Number(validationResult.user.exp);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiresIn = Number.isFinite(exp) ? Math.max(exp - nowSeconds, 0) : 0;

    const syntheticResponse: ShutterAuthResponse = {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: expiresIn,
      user: {
        id: userId,
        // Never the email: the username is stamped as the author of facts,
        // and an email there would be readable by everyone (#1102).
        username: validationResult.user.username || "",
        email: validationResult.user.email || "",
        is_admin:
          validationResult.user.admin ??
          validationResult.user.is_admin ??
          false,
      },
    };

    return this.scopedTokenService.enrichAuthResponse(syntheticResponse, {
      forcedEnvironmentId: environmentId,
    });
  }

  async logout(accessToken: string, refreshToken?: string): Promise<any> {
    this.assertAccessTokenShape(accessToken);

    const validationResult =
      await this.shutterClient.validateToken(accessToken);
    if (!validationResult.valid || !validationResult.user) {
      throw new HttpException(
        {
          success: false,
          code: "invalid_token",
          message: "Invalid access token",
        },
        HttpStatus.UNAUTHORIZED,
      );
    }

    return this.shutterClient.logout(accessToken, refreshToken);
  }

  private assertAccessTokenShape(accessToken: string): void {
    if (!accessToken?.trim()) {
      throw new HttpException(
        {
          success: false,
          code: "invalid_token",
          message: "No token provided",
        },
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (accessToken.startsWith("srt_")) {
      throw new HttpException(
        {
          success: false,
          code: "invalid_token_type",
          message: "Access token required in Authorization bearer",
        },
        HttpStatus.UNAUTHORIZED,
      );
    }

    const tokenSegments = accessToken.split(".");
    if (tokenSegments.length !== 3) {
      throw new HttpException(
        {
          success: false,
          code: "invalid_token_type",
          message: "Access token required in Authorization bearer",
        },
        HttpStatus.UNAUTHORIZED,
      );
    }
  }
}
