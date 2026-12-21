import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository, LessThan, IsNull } from "typeorm";
import type { Uid } from "@relica/types";
import { UsersService } from "../users/users.service";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import { RefreshToken } from "../entities/refresh-token.entity";
import { tokenConfig } from "./constants";
import * as crypto from "crypto";
import { LoginThrottle } from "./login-throttle";
import {
  signInFailedLine,
  signInRefusedLine,
  signInSucceededLine,
} from "./login-log";

export interface LoginDto {
  username: string;
  password: string;
}

export interface MintScopedTokenDto {
  sub: string;
  userId: number;
  username?: string;
  email: string;
  admin: boolean;
  defaultCollectionId: Uid;
  visibleCollections: Uid[];
  environmentId?: number;
  personUid?: Uid;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token?: string;
  token_type: string;
  expires_in: number;
  user: {
    id: number | string;
    username: string;
    email: string;
    is_admin: boolean;
  };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private static readonly tokenReuseGracePeriodMs = 10_000;

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private configService: ConfigService,
    @InjectRepository(RefreshToken)
    private refreshTokenRepository: Repository<RefreshToken>,
    private loginThrottle: LoginThrottle,
  ) {
    this.cleanExpiredTokens().catch((err) =>
      this.logger.warn("Failed to clean expired tokens on startup", err),
    );
  }

  async signIn(
    loginDto: LoginDto,
    clientAddress: string,
  ): Promise<AuthTokenResponse> {
    const username = loginDto?.username;
    const password = loginDto?.password;
    const attempt = { username, address: clientAddress };

    const verdict = this.loginThrottle.begin(username);
    if ("retryAfterMs" in verdict) {
      const retryAfterSeconds = Math.ceil(verdict.retryAfterMs / 1000);
      this.logger.warn(signInRefusedLine(attempt, retryAfterSeconds));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          message: `Too many sign-in attempts. Try again in ${retryAfterSeconds} seconds.`,
          retryAfterSeconds,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const wellFormed =
      typeof username === "string" && typeof password === "string";
    const found = wellFormed
      ? await this.usersService.findByUsername(username)
      : undefined;
    const user = found?.is_active ? found : undefined;
    const passwordMatches = await this.usersService.verifyPassword(
      wellFormed ? password : "",
      user ? user.password_hash : await this.usersService.dummyHash,
    );

    if (!user || !passwordMatches) {
      this.logger.warn(signInFailedLine(attempt));
      throw new UnauthorizedException("Invalid credentials");
    }

    this.loginThrottle.recordSuccess(username);
    this.logger.log(signInSucceededLine(attempt));
    await this.usersService.updateLastLogin(user.id);

    const accessToken = await this.signAccessToken(
      user.id,
      user.email,
      user.is_admin,
    );
    const refreshToken = await this.generateRefreshToken(user.id);

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: "Bearer",
      expires_in: tokenConfig.accessTokenExpiresInSeconds,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        is_admin: user.is_admin,
      },
    };
  }

  async refreshAccessToken(
    rawRefreshToken: string,
  ): Promise<AuthTokenResponse> {
    const tokenHash = this.hashToken(rawRefreshToken);

    const storedToken = await this.refreshTokenRepository.findOne({
      where: { tokenHash },
    });

    if (!storedToken) {
      throw new UnauthorizedException("Invalid refresh token");
    }

    if (storedToken.revokedAt) {
      const recoveredResponse =
        await this.tryRecoverFromRecentRotation(storedToken);
      if (recoveredResponse) {
        return recoveredResponse;
      }

      this.logger.warn(
        `Refresh token reuse detected for user ${storedToken.userId} — revoking all tokens`,
      );
      await this.revokeAllUserTokens(storedToken.userId);
      throw new UnauthorizedException(
        "Refresh token reuse detected — all sessions revoked",
      );
    }

    return this.rotateTokenAndIssueAuthResponse(storedToken);
  }

  async revokeRefreshToken(rawRefreshToken: string): Promise<void> {
    const tokenHash = this.hashToken(rawRefreshToken);
    const storedToken = await this.refreshTokenRepository.findOne({
      where: { tokenHash },
    });

    if (storedToken && !storedToken.revokedAt) {
      storedToken.revokedAt = new Date();
      await this.refreshTokenRepository.save(storedToken);
    }
  }

  async revokeAllUserTokens(userId: number): Promise<void> {
    await this.refreshTokenRepository.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  async validateToken(token: string): Promise<any> {
    try {
      const payload = await this.jwtService.verifyAsync(token);
      return {
        valid: true,
        user: payload,
      };
    } catch (error) {
      throw new UnauthorizedException("Invalid token");
    }
  }

  async getProfile(userId: number) {
    const user = await this.usersService.findById(userId);
    if (!user) {
      throw new UnauthorizedException("User not found");
    }
    return {
      sub: user.id.toString(),
      username: user.email,
    };
  }

  async createGuestToken() {
    const payload = {
      userId: "guest",
      email: "guest",
      roles: ["setup"],
      guest: true,
    };

    const token = await this.jwtService.signAsync(payload, {
      expiresIn: "30m",
    });

    return {
      access_token: token,
      token_type: "Bearer",
      expires_in: 1800,
      user: {
        id: "guest",
        username: "guest",
        roles: ["setup"],
      },
    };
  }

  async mintScopedToken(
    payload: MintScopedTokenDto,
  ): Promise<{ access_token: string }> {
    const claims: Record<string, unknown> = {
      sub: payload.sub,
      userId: payload.userId,
      email: payload.email,
      admin: payload.admin,
      defaultCollectionId: payload.defaultCollectionId,
      visibleCollections: payload.visibleCollections,
    };

    if (payload.username) {
      claims.username = payload.username;
    }

    if (payload.environmentId != null) {
      claims.environmentId = payload.environmentId;
    }

    if (payload.personUid != null) {
      claims.personUid = payload.personUid;
    }

    const token = await this.jwtService.signAsync(claims, {
      expiresIn: tokenConfig.accessTokenExpiresIn,
    });

    return { access_token: token };
  }

  private async tryRecoverFromRecentRotation(
    revokedToken: RefreshToken,
  ): Promise<AuthTokenResponse | null> {
    const now = Date.now();
    const revokedAtMs = revokedToken.revokedAt.getTime();
    const elapsedMs = now - revokedAtMs;
    const withinGracePeriod =
      elapsedMs >= 0 && elapsedMs <= AuthService.tokenReuseGracePeriodMs;

    if (!withinGracePeriod || !revokedToken.replacedByTokenHash) {
      return null;
    }

    const replacementToken = await this.refreshTokenRepository.findOne({
      where: { tokenHash: revokedToken.replacedByTokenHash },
    });

    if (!replacementToken) {
      return null;
    }

    if (replacementToken.userId !== revokedToken.userId) {
      return null;
    }

    if (replacementToken.revokedAt) {
      return null;
    }

    if (replacementToken.expiresAt < new Date()) {
      return null;
    }

    return this.rotateTokenAndIssueAuthResponse(replacementToken);
  }

  private async rotateTokenAndIssueAuthResponse(
    tokenToRotate: RefreshToken,
  ): Promise<AuthTokenResponse> {
    if (tokenToRotate.expiresAt < new Date()) {
      throw new UnauthorizedException("Refresh token expired");
    }

    const user = await this.usersService.findById(tokenToRotate.userId);
    if (!user || !user.is_active) {
      throw new UnauthorizedException("User not found or inactive");
    }

    const newRefreshToken = await this.generateRefreshToken(user.id);
    const newTokenHash = this.hashToken(newRefreshToken);

    tokenToRotate.revokedAt = new Date();
    tokenToRotate.replacedByTokenHash = newTokenHash;
    await this.refreshTokenRepository.save(tokenToRotate);

    const accessToken = await this.signAccessToken(
      user.id,
      user.email,
      user.is_admin,
    );

    return {
      access_token: accessToken,
      refresh_token: newRefreshToken,
      token_type: "Bearer",
      expires_in: tokenConfig.accessTokenExpiresInSeconds,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        is_admin: user.is_admin,
      },
    };
  }

  private async signAccessToken(
    userId: number,
    email: string,
    isAdmin: boolean,
  ): Promise<string> {
    const payload = { userId, email, admin: isAdmin };
    return this.jwtService.signAsync(payload, {
      expiresIn: tokenConfig.accessTokenExpiresIn,
    });
  }

  private async generateRefreshToken(userId: number): Promise<string> {
    const rawToken = crypto.randomBytes(40).toString("hex");
    const tokenHash = this.hashToken(rawToken);

    const expiresAt = new Date(
      Date.now() + tokenConfig.refreshTokenExpiresInSeconds * 1000,
    );

    const refreshToken = this.refreshTokenRepository.create({
      userId,
      tokenHash,
      expiresAt,
    });
    await this.refreshTokenRepository.save(refreshToken);

    return rawToken;
  }

  private hashToken(token: string): string {
    return crypto.createHash("sha256").update(token).digest("hex");
  }

  private async cleanExpiredTokens(): Promise<void> {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const result = await this.refreshTokenRepository.delete({
      createdAt: LessThan(thirtyDaysAgo),
    });

    if (result.affected > 0) {
      this.logger.log(`Cleaned ${result.affected} expired refresh tokens`);
    }
  }
}
