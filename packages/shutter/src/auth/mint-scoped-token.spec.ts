import { UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { ConfigService } from "@nestjs/config";
import { AuthService, MintScopedTokenDto } from "./auth.service";
import { InternalServiceGuard } from "./internal-service.guard";
import { ExecutionContext } from "@nestjs/common";

// ---------- AuthService.mintScopedToken() ----------

describe("AuthService.mintScopedToken", () => {
  let authService: AuthService;
  let jwtService: { signAsync: jest.Mock; verifyAsync: jest.Mock };

  beforeEach(() => {
    jwtService = {
      signAsync: jest.fn().mockResolvedValue("signed-scoped-token"),
      verifyAsync: jest.fn(),
    };

    const refreshTokenRepository = {
      findOne: jest.fn(),
      save: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn().mockResolvedValue({ affected: 0 }),
    };

    authService = new AuthService(
      {} as ConstructorParameters<typeof AuthService>[0],
      jwtService as unknown as JwtService,
      {} as ConfigService,
      refreshTokenRepository as unknown as ConstructorParameters<
        typeof AuthService
      >[3],
    );
  });

  const basePayload: MintScopedTokenDto = {
    sub: "42",
    userId: 42,
    email: "alice@example.com",
    admin: false,
    defaultCollectionId: "100",
    visibleCollections: ["100", "200"],
  };

  it("signs a token with the correct scope claims", async () => {
    const result = await authService.mintScopedToken(basePayload);

    expect(result).toEqual({ access_token: "signed-scoped-token" });
    expect(jwtService.signAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        sub: "42",
        userId: 42,
        email: "alice@example.com",
        admin: false,
        defaultCollectionId: "100",
        visibleCollections: ["100", "200"],
      }),
      expect.objectContaining({ expiresIn: expect.any(String) }),
    );
  });

  it("uses the configured access token TTL", async () => {
    await authService.mintScopedToken(basePayload);

    const [, options] = jwtService.signAsync.mock.calls[0];
    expect(options.expiresIn).toBeDefined();
    expect(typeof options.expiresIn).toBe("string");
  });

  it("includes environmentId when provided", async () => {
    const payload = { ...basePayload, environmentId: 7 };

    await authService.mintScopedToken(payload);

    const [claims] = jwtService.signAsync.mock.calls[0];
    expect(claims.environmentId).toBe(7);
  });

  it("omits environmentId when not provided", async () => {
    await authService.mintScopedToken(basePayload);

    const [claims] = jwtService.signAsync.mock.calls[0];
    expect(claims).not.toHaveProperty("environmentId");
  });

  it("includes username when provided", async () => {
    await authService.mintScopedToken({ ...basePayload, username: "alice" });

    const [claims] = jwtService.signAsync.mock.calls[0];
    expect(claims.username).toBe("alice");
  });

  it("omits username when not provided", async () => {
    await authService.mintScopedToken(basePayload);

    const [claims] = jwtService.signAsync.mock.calls[0];
    expect(claims).not.toHaveProperty("username");
  });

  it("includes personUid when provided", async () => {
    const payload = { ...basePayload, personUid: "1000000081" };

    await authService.mintScopedToken(payload);

    const [claims] = jwtService.signAsync.mock.calls[0];
    expect(claims.personUid).toBe("1000000081");
  });

  it("omits personUid when not provided", async () => {
    await authService.mintScopedToken(basePayload);

    const [claims] = jwtService.signAsync.mock.calls[0];
    expect(claims).not.toHaveProperty("personUid");
  });
});

// ---------- InternalServiceGuard ----------

describe("InternalServiceGuard", () => {
  let guard: InternalServiceGuard;

  beforeEach(() => {
    guard = new InternalServiceGuard();
  });

  function makeContext(ip: string): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ ip }),
      }),
    } as unknown as ExecutionContext;
  }

  it.each(["127.0.0.1", "::1", "::ffff:127.0.0.1"])(
    "accepts loopback IP %s",
    (ip) => {
      expect(guard.canActivate(makeContext(ip))).toBe(true);
    },
  );

  it("rejects non-loopback IP", () => {
    expect(() => guard.canActivate(makeContext("192.168.1.50"))).toThrow(
      UnauthorizedException,
    );
  });

  it("rejects with descriptive message for external IP", () => {
    expect(() => guard.canActivate(makeContext("10.0.0.1"))).toThrow(
      "This endpoint is restricted to internal service calls",
    );
  });
});
