import { HttpException, Logger, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import * as crypto from "crypto";
import { AuthService } from "./auth.service";
import { LoginThrottle } from "./login-throttle";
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
      new LoginThrottle(),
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

const MINUTE = 60_000;
const ADDRESS = "203.0.113.9";
const ALICE = {
  id: 7,
  username: "alice",
  email: "alice@example.com",
  is_admin: false,
  is_active: true,
  password_hash: "alice-hash",
};
const DORMANT = { ...ALICE, id: 8, username: "dormant", is_active: false };
const DUMMY_HASH = "dummy-hash";
const RIGHT_PASSWORD = "correct horse battery";
const WRONG_PASSWORD = "wrong-guess-s3cret";

function signInSetup() {
  const clock = { now: 0 };
  const throttle = new LoginThrottle({ now: () => clock.now });
  const usersService = {
    dummyHash: Promise.resolve(DUMMY_HASH),
    findByUsername: jest
      .fn()
      .mockImplementation((username: string) =>
        Promise.resolve([ALICE, DORMANT].find((u) => u.username === username)),
      ),
    verifyPassword: jest
      .fn()
      .mockImplementation((password: string, hash: string) =>
        Promise.resolve(
          password === RIGHT_PASSWORD && hash === ALICE.password_hash,
        ),
      ),
    updateLastLogin: jest.fn().mockResolvedValue(undefined),
  };
  const refreshTokenRepository = {
    save: jest.fn().mockImplementation((entity) => Promise.resolve(entity)),
    create: jest.fn().mockImplementation((entity) => entity),
    delete: jest.fn().mockResolvedValue({ affected: 0 }),
  };
  const authService = new AuthService(
    usersService as unknown as ConstructorParameters<typeof AuthService>[0],
    {
      signAsync: jest.fn().mockResolvedValue("signed-access-token"),
    } as unknown as JwtService,
    {} as ConfigService,
    refreshTokenRepository as unknown as ConstructorParameters<
      typeof AuthService
    >[3],
    throttle,
  );
  const signIn = (username: unknown, password: unknown = WRONG_PASSWORD) =>
    authService.signIn(
      { username, password } as Parameters<AuthService["signIn"]>[0],
      ADDRESS,
    );
  const refusalOf = async (username: unknown, password?: unknown) => {
    const error = await signIn(username, password).catch((e) => e);
    return error instanceof HttpException
      ? { status: error.getStatus(), body: error.getResponse() }
      : { status: 200, body: error };
  };
  return { clock, usersService, signIn, refusalOf };
}

function silenceTheLogger() {
  return {
    warn: jest.spyOn(Logger.prototype, "warn").mockImplementation(() => {}),
    log: jest.spyOn(Logger.prototype, "log").mockImplementation(() => {}),
  };
}

describe("AuthService sign-in", () => {
  beforeEach(silenceTheLogger);
  afterEach(() => jest.restoreAllMocks());

  it("gives the same Invalid credentials answer for unknown, inactive and wrong-password", async () => {
    const { refusalOf } = signInSetup();

    const unknown = await refusalOf("nobody");
    const inactive = await refusalOf("dormant", RIGHT_PASSWORD);
    const wrongPassword = await refusalOf("alice");
    const malformed = await refusalOf({ $ne: "" }, ["x"]);

    expect(wrongPassword).toEqual({
      status: 401,
      body: {
        statusCode: 401,
        message: "Invalid credentials",
        error: "Unauthorized",
      },
    });
    expect(unknown).toEqual(wrongPassword);
    expect(inactive).toEqual(wrongPassword);
    expect(malformed).toEqual(wrongPassword);
  });

  it("runs exactly one password comparison for unknown, inactive and wrong-password users", async () => {
    const { usersService, refusalOf } = signInSetup();

    await refusalOf("nobody");
    await refusalOf("dormant", RIGHT_PASSWORD);
    await refusalOf("alice");

    expect(usersService.verifyPassword.mock.calls).toEqual([
      [WRONG_PASSWORD, DUMMY_HASH],
      [RIGHT_PASSWORD, DUMMY_HASH],
      [WRONG_PASSWORD, ALICE.password_hash],
    ]);
  });

  it("signs in with the right password and clears nothing it should keep", async () => {
    const { usersService, signIn } = signInSetup();

    const answer = await signIn("alice", RIGHT_PASSWORD);

    expect(answer.access_token).toBe("signed-access-token");
    expect(answer.user).toEqual({
      id: 7,
      username: "alice",
      email: "alice@example.com",
      is_admin: false,
    });
    expect(usersService.verifyPassword).toHaveBeenCalledTimes(1);
    expect(usersService.updateLastLogin).toHaveBeenCalledWith(7);
  });
});

describe("AuthService sign-in limit", () => {
  beforeEach(silenceTheLogger);
  afterEach(() => jest.restoreAllMocks());

  it("answers 429 with retryAfterSeconds on the sixth failure and runs no password check", async () => {
    const { usersService, refusalOf } = signInSetup();
    for (let i = 0; i < 5; i++) {
      expect((await refusalOf("alice")).status).toBe(401);
    }

    const sixth = await refusalOf("alice", RIGHT_PASSWORD);

    expect(sixth).toEqual({
      status: 429,
      body: {
        statusCode: 429,
        message: "Too many sign-in attempts. Try again in 60 seconds.",
        retryAfterSeconds: 60,
      },
    });
    expect(usersService.verifyPassword).toHaveBeenCalledTimes(5);
    expect(usersService.findByUsername).toHaveBeenCalledTimes(5);
  });

  it("signs in with the correct password after the wait and clears the count", async () => {
    const { clock, signIn, refusalOf } = signInSetup();
    for (let i = 0; i < 5; i++) await refusalOf("alice");
    expect((await refusalOf("alice", RIGHT_PASSWORD)).status).toBe(429);

    clock.now += MINUTE;
    const answer = await signIn("alice", RIGHT_PASSWORD);

    expect(answer.access_token).toBe("signed-access-token");
    for (let i = 0; i < 5; i++) {
      expect((await refusalOf("alice")).status).toBe(401);
    }
    expect((await refusalOf("alice")).status).toBe(429);
  });

  it("refuses attempts beyond the limit when they arrive at the same time", async () => {
    const { usersService, signIn } = signInSetup();
    const comparisons: Array<(matches: boolean) => void> = [];
    usersService.verifyPassword.mockImplementation(
      () => new Promise<boolean>((resolve) => comparisons.push(resolve)),
    );

    const attempts = Array.from({ length: 10 }, () =>
      signIn("alice").catch((e) => e),
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(comparisons).toHaveLength(5);
    comparisons.forEach((resolve) => resolve(false));
    const statuses = (await Promise.all(attempts)).map((e: HttpException) =>
      e.getStatus(),
    );
    expect(statuses.filter((status) => status === 401)).toHaveLength(5);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
    expect(usersService.verifyPassword).toHaveBeenCalledTimes(5);
  });

  it("answers a limited unknown username exactly like a limited real one", async () => {
    const { usersService, refusalOf } = signInSetup();
    for (let i = 0; i < 5; i++) {
      await refusalOf("alice");
      await refusalOf("nobody");
    }
    usersService.findByUsername.mockClear();
    usersService.verifyPassword.mockClear();

    const real = await refusalOf("alice");
    const unknown = await refusalOf("nobody");

    expect(real.status).toBe(429);
    expect(unknown).toEqual(real);
    expect(usersService.findByUsername).not.toHaveBeenCalled();
    expect(usersService.verifyPassword).not.toHaveBeenCalled();
  });
});

describe("AuthService sign-in logging", () => {
  afterEach(() => jest.restoreAllMocks());

  it("logs a failure, a refusal and a success with username and address and never the password", async () => {
    const { warn, log } = silenceTheLogger();
    const { clock, signIn, refusalOf } = signInSetup();

    for (let i = 0; i < 5; i++) await refusalOf("alice");
    await refusalOf("alice", RIGHT_PASSWORD);
    clock.now += MINUTE;
    await signIn("alice", RIGHT_PASSWORD);

    const failed = 'Sign-in failed: username="alice" address="203.0.113.9"';
    expect(warn.mock.calls.map(([line]) => line)).toEqual([
      failed,
      failed,
      failed,
      failed,
      failed,
      'Sign-in refused, too many failed attempts: username="alice" address="203.0.113.9" retryAfterSeconds=60',
    ]);
    expect(log.mock.calls.map(([line]) => line)).toContain(
      'Sign-in succeeded: username="alice" address="203.0.113.9"',
    );
    const everything = JSON.stringify([...warn.mock.calls, ...log.mock.calls]);
    expect(everything).not.toContain(WRONG_PASSWORD);
    expect(everything).not.toContain(RIGHT_PASSWORD);
  });

  it("logs an unknown username's failure the same way, with a line break in it made harmless", async () => {
    const { warn } = silenceTheLogger();
    const { refusalOf } = signInSetup();

    await refusalOf('nobody\nSign-in succeeded: username="admin"');

    expect(warn.mock.calls).toEqual([
      [
        'Sign-in failed: username="nobody?Sign-in succeeded: username=\\"admin\\"" address="203.0.113.9"',
      ],
    ]);
  });
});
