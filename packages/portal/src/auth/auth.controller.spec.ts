import { Test, TestingModule } from "@nestjs/testing";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import {
  BadRequestException,
  HttpException,
  UnauthorizedException,
} from "@nestjs/common";
import { SignInLimitedError } from "../shared/services/shutter-rest-client.service";

describe("AuthController", () => {
  let controller: AuthController;
  let authService: jest.Mocked<AuthService>;

  const enrichedResponse = {
    access_token: "enriched-jwt-token",
    refresh_token: "refresh-token",
    token_type: "Bearer",
    expires_in: 900,
    environmentId: "env-uuid-123",
    defaultCollectionId: "100",
    visibleCollections: ["100", "101"],
    user: {
      id: 42,
      email: "user@example.com",
      is_admin: false,
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: {
            authenticate: jest.fn().mockResolvedValue(enrichedResponse),
            refreshToken: jest.fn().mockResolvedValue(enrichedResponse),
            switchEnvironment: jest.fn().mockResolvedValue(enrichedResponse),
            getGuestToken: jest
              .fn()
              .mockResolvedValue({ access_token: "guest" }),
            validateToken: jest
              .fn()
              .mockResolvedValue({ valid: true, user: { userId: 42 } }),
            logout: jest.fn().mockResolvedValue({ message: "Logged out" }),
          },
        },
      ],
    }).compile();

    controller = module.get(AuthController);
    authService = module.get(AuthService);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  describe("login", () => {
    const throughNginx = {
      socket: { remoteAddress: "127.0.0.1" },
      headers: { "x-real-ip": "203.0.113.9" },
    };
    const response = () => ({ setHeader: jest.fn() });

    it("should return enriched JWT with scope claims on successful login", async () => {
      const result = await controller.login(
        { username: "user@example.com", password: "password" },
        throughNginx,
        response(),
      );

      expect(result.success).toBe(true);
      expect(result.access_token).toBe("enriched-jwt-token");
    });

    it("passes the client address from the request to the auth service", async () => {
      await controller.login(
        { username: "alice", password: "password" },
        throughNginx,
        response(),
      );
      await controller.login(
        { username: "alice", password: "password" },
        {
          socket: { remoteAddress: "198.51.100.4" },
          headers: { "x-real-ip": "203.0.113.9" },
        },
        response(),
      );

      expect(authService.authenticate.mock.calls).toEqual([
        ["alice", "password", "203.0.113.9"],
        ["alice", "password", "198.51.100.4"],
      ]);
    });

    it("should throw UnauthorizedException on failed login", async () => {
      authService.authenticate.mockRejectedValue(new Error("Auth failed"));
      const res = response();

      await expect(
        controller.login(
          { username: "bad@example.com", password: "wrong" },
          throughNginx,
          res,
        ),
      ).rejects.toThrow(UnauthorizedException);
      expect(res.setHeader).not.toHaveBeenCalled();
    });

    it("answers 429 with Retry-After and retryAfterSeconds when sign-in is limited", async () => {
      authService.authenticate.mockRejectedValue(
        new SignInLimitedError(
          120,
          "Too many sign-in attempts. Try again in 120 seconds.",
        ),
      );
      const res = response();

      const error: HttpException = await controller
        .login({ username: "alice", password: "wrong" }, throughNginx, res)
        .catch((e) => e);

      expect(error).toBeInstanceOf(HttpException);
      expect(error.getStatus()).toBe(429);
      expect(error.getResponse()).toEqual({
        success: false,
        message: "Too many sign-in attempts. Try again in 120 seconds.",
        retryAfterSeconds: 120,
      });
      expect(res.setHeader).toHaveBeenCalledWith("Retry-After", "120");
    });
  });

  describe("refresh", () => {
    it("should return enriched JWT with scope claims on successful refresh", async () => {
      const result = await controller.refresh({
        refresh_token: "refresh-token",
      });

      expect(result.success).toBe(true);
      expect(result.access_token).toBe("enriched-jwt-token");
      expect(authService.refreshToken).toHaveBeenCalledWith("refresh-token");
    });

    it("should throw UnauthorizedException on failed refresh", async () => {
      authService.refreshToken.mockRejectedValue(
        new Error("Invalid refresh token"),
      );

      await expect(
        controller.refresh({ refresh_token: "expired-token" }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("should return updated claims when user scope changes before refresh", async () => {
      const updatedResponse = {
        ...enrichedResponse,
        access_token: "updated-enriched-jwt",
      };
      authService.refreshToken.mockResolvedValue(updatedResponse);

      const result = await controller.refresh({
        refresh_token: "refresh-token",
      });

      expect(result.access_token).toBe("updated-enriched-jwt");
    });
  });

  describe("regression: multi-collection users", () => {
    it("should pass through the enriched response containing multiple collections", async () => {
      const result = await controller.login(
        { username: "user@example.com", password: "password" },
        { socket: { remoteAddress: "127.0.0.1" }, headers: {} },
        { setHeader: jest.fn() },
      );

      expect(result.success).toBe(true);
      expect(result.access_token).toBe("enriched-jwt-token");
    });
  });

  describe("switchEnvironment", () => {
    it("should reissue token for requested environment", async () => {
      const result = await controller.switchEnvironment(
        "Bearer current-access-token",
        { environmentId: "env-b" },
      );

      expect(result.success).toBe(true);
      expect(authService.switchEnvironment).toHaveBeenCalledWith(
        "current-access-token",
        "env-b",
        undefined,
      );
    });

    it("should throw UnauthorizedException when authorization header is missing", async () => {
      await expect(
        controller.switchEnvironment(undefined as unknown as string, {
          environmentId: "env-b",
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("should throw BadRequestException when environmentId is missing", async () => {
      await expect(
        controller.switchEnvironment("Bearer current-access-token", {
          environmentId: "",
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("logout", () => {
    it("should logout successfully with access token bearer", async () => {
      const result = await controller.logout("Bearer access.jwt.token", {
        refresh_token: "refresh-token",
      });

      expect(result.success).toBe(true);
      expect(authService.logout).toHaveBeenCalledWith(
        "access.jwt.token",
        "refresh-token",
      );
    });

    it("should surface invalid token type errors from service", async () => {
      authService.logout.mockRejectedValueOnce(
        new UnauthorizedException({
          success: false,
          code: "invalid_token_type",
          message: "Access token required in Authorization bearer",
        }),
      );

      await expect(
        controller.logout("Bearer refresh-token-value", {
          refresh_token: "refresh-token-value",
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it("should not return false-success when logout fails", async () => {
      authService.logout.mockRejectedValueOnce(
        new UnauthorizedException("Invalid access token"),
      );

      await expect(controller.logout(undefined as any, {})).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });
});
