import { UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import * as crypto from "crypto";
import { AuthService } from "./auth.service";
import { RefreshToken } from "../entities/refresh-token.entity";

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function makeRefreshToken(overrides: Partial<RefreshToken>): RefreshToken {
  return {
    id: 1,
    userId: 1,
    tokenHash: "hash",
    expiresAt: new Date(Date.now() + 60_000),
    createdAt: new Date(),
    revokedAt: null,
    replacedByTokenHash: null,
    user: null,
    ...overrides,
  } as RefreshToken;
}

describe("AuthService refresh token grace period", () => {
  let authService: AuthService;
  let usersService: { findById: jest.Mock };
  let jwtService: JwtService;
  let configService: ConfigService;
  let refreshTokenRepository: {
    findOne: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  let tokenStore: Map<string, RefreshToken>;

  beforeEach(() => {
    tokenStore = new Map<string, RefreshToken>();

    usersService = {
      findById: jest.fn().mockResolvedValue({
        id: 1,
        username: "alice",
        email: "alice@example.com",
        is_admin: false,
        is_active: true,
      }),
    };

    refreshTokenRepository = {
      findOne: jest.fn().mockImplementation(({ where }) => {
        return Promise.resolve(tokenStore.get(where.tokenHash) ?? null);
      }),
      save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
      create: jest.fn().mockImplementation((entity) => entity),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
    };

    jwtService = {
      signAsync: jest.fn().mockResolvedValue("signed-access-token"),
      verifyAsync: jest.fn(),
    } as unknown as JwtService;

    configService = {} as ConfigService;

    authService = new AuthService(
      usersService as unknown as ConstructorParameters<typeof AuthService>[0],
      jwtService,
      configService,
      refreshTokenRepository as unknown as ConstructorParameters<
        typeof AuthService
      >[3],
    );
  });

  it("grace period success: revoked token within window + valid replacement issues fresh tokens", async () => {
    const oldRawToken = "old-refresh-token";
    const replacementHash = hashToken("replacement-token");

    const revokedToken = makeRefreshToken({
      userId: 1,
      tokenHash: hashToken(oldRawToken),
      revokedAt: new Date(Date.now() - 1_000),
      replacedByTokenHash: replacementHash,
    });
    const replacementToken = makeRefreshToken({
      id: 2,
      userId: 1,
      tokenHash: replacementHash,
      revokedAt: null,
      replacedByTokenHash: null,
    });

    tokenStore.set(revokedToken.tokenHash, revokedToken);
    tokenStore.set(replacementToken.tokenHash, replacementToken);

    jest
      .spyOn(
        authService as unknown as {
          generateRefreshToken: (userId: number) => Promise<string>;
        },
        "generateRefreshToken",
      )
      .mockResolvedValue("fresh-refresh-token");
    jest
      .spyOn(
        authService as unknown as {
          signAccessToken: (
            userId: number,
            email: string,
            isAdmin: boolean,
          ) => Promise<string>;
        },
        "signAccessToken",
      )
      .mockResolvedValue("fresh-access-token");
    const revokeAllSpy = jest
      .spyOn(authService, "revokeAllUserTokens")
      .mockResolvedValue();

    const response = await authService.refreshAccessToken(oldRawToken);

    expect(response.access_token).toBe("fresh-access-token");
    expect(response.refresh_token).toBe("fresh-refresh-token");
    expect(revokeAllSpy).not.toHaveBeenCalled();
    expect(replacementToken.revokedAt).toBeInstanceOf(Date);
    expect(replacementToken.replacedByTokenHash).toBe(
      hashToken("fresh-refresh-token"),
    );
    expect(refreshTokenRepository.save).toHaveBeenCalledWith(replacementToken);
  });

  it("grace period expired: revoked token outside window revokes all sessions", async () => {
    const oldRawToken = "old-refresh-token";
    const revokedToken = makeRefreshToken({
      userId: 1,
      tokenHash: hashToken(oldRawToken),
      revokedAt: new Date(Date.now() - 11_000),
      replacedByTokenHash: hashToken("replacement-token"),
    });

    tokenStore.set(revokedToken.tokenHash, revokedToken);

    const revokeAllSpy = jest
      .spyOn(authService, "revokeAllUserTokens")
      .mockResolvedValue();
    const refreshPromise = authService.refreshAccessToken(oldRawToken);

    await expect(refreshPromise).rejects.toThrow(UnauthorizedException);
    await expect(refreshPromise).rejects.toThrow(
      "Refresh token reuse detected — all sessions revoked",
    );
    expect(revokeAllSpy).toHaveBeenCalledWith(1);
  });

  it("replacement already revoked: within window but replacement consumed revokes all sessions", async () => {
    const oldRawToken = "old-refresh-token";
    const replacementHash = hashToken("replacement-token");

    const revokedToken = makeRefreshToken({
      userId: 1,
      tokenHash: hashToken(oldRawToken),
      revokedAt: new Date(Date.now() - 1_000),
      replacedByTokenHash: replacementHash,
    });
    const revokedReplacementToken = makeRefreshToken({
      id: 2,
      userId: 1,
      tokenHash: replacementHash,
      revokedAt: new Date(),
    });

    tokenStore.set(revokedToken.tokenHash, revokedToken);
    tokenStore.set(revokedReplacementToken.tokenHash, revokedReplacementToken);

    const revokeAllSpy = jest
      .spyOn(authService, "revokeAllUserTokens")
      .mockResolvedValue();

    await expect(authService.refreshAccessToken(oldRawToken)).rejects.toThrow(
      "Refresh token reuse detected — all sessions revoked",
    );
    expect(revokeAllSpy).toHaveBeenCalledWith(1);
  });

  it("no replacedByTokenHash: within window but no replacement chain revokes all sessions", async () => {
    const oldRawToken = "old-refresh-token";
    const revokedToken = makeRefreshToken({
      userId: 1,
      tokenHash: hashToken(oldRawToken),
      revokedAt: new Date(Date.now() - 1_000),
      replacedByTokenHash: null,
    });

    tokenStore.set(revokedToken.tokenHash, revokedToken);

    const revokeAllSpy = jest
      .spyOn(authService, "revokeAllUserTokens")
      .mockResolvedValue();

    await expect(authService.refreshAccessToken(oldRawToken)).rejects.toThrow(
      "Refresh token reuse detected — all sessions revoked",
    );
    expect(revokeAllSpy).toHaveBeenCalledWith(1);
  });
});
