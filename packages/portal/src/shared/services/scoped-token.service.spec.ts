import { Test, TestingModule } from "@nestjs/testing";
import { JwtService } from "@nestjs/jwt";
import { ScopedTokenService, ShutterAuthResponse } from "./scoped-token.service";
import { CollectionScopeService } from "./collection-scope.service";
import { ApertureWebSocketClientService } from "./aperture-websocket-client.service";
import { ShutterRestClientService } from "./shutter-rest-client.service";

describe("ScopedTokenService", () => {
  let service: ScopedTokenService;
  let jwtService: JwtService;
  let collectionScopeService: jest.Mocked<CollectionScopeService>;
  let apertureClient: jest.Mocked<ApertureWebSocketClientService>;
  let shutterClient: jest.Mocked<ShutterRestClientService>;

  const mockShutterResponse: ShutterAuthResponse = {
    access_token: "shutter-jwt-token",
    refresh_token: "refresh-token-value",
    token_type: "Bearer",
    expires_in: 900,
    user: {
      id: 42,
      email: "user@example.com",
      is_admin: false,
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ScopedTokenService,
        {
          provide: JwtService,
          useValue: {
            signAsync: jest.fn().mockResolvedValue("enriched-jwt-token"),
          },
        },
        {
          provide: CollectionScopeService,
          useValue: {
            resolveForJwt: jest.fn().mockResolvedValue({
              visibleCollections: [100, 101, 102],
              defaultCollectionId: 100,
              activeEnvironmentId: "env-uuid-123",
            }),
          },
        },
        {
          provide: ApertureWebSocketClientService,
          useValue: {
            getEnvironment: jest
              .fn()
              .mockResolvedValue({ uid: "env-uuid-123" }),
          },
        },
        {
          provide: ShutterRestClientService,
          useValue: {
            updateUserSettings: jest.fn().mockResolvedValue({}),
          },
        },
      ],
    }).compile();

    service = module.get(ScopedTokenService);
    jwtService = module.get(JwtService);
    collectionScopeService = module.get(CollectionScopeService);
    apertureClient = module.get(ApertureWebSocketClientService);
    shutterClient = module.get(ShutterRestClientService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("enrichAuthResponse", () => {
    it("should include required flat claims in the JWT payload", async () => {
      await service.enrichAuthResponse(mockShutterResponse);

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          sub: "42",
          userId: 42,
          email: "user@example.com",
          admin: false,
          defaultCollectionId: 100,
          visibleCollections: [100, 101, 102],
          environmentId: "env-uuid-123",
        }),
      );
    });

    it("should return enriched access_token and pass through other fields", async () => {
      const result = await service.enrichAuthResponse(mockShutterResponse);

      expect(result.access_token).toBe("enriched-jwt-token");
      expect(result.refresh_token).toBe("refresh-token-value");
      expect(result.token_type).toBe("Bearer");
      expect(result.expires_in).toBe(900);
      expect(result.user).toEqual(mockShutterResponse.user);
    });

    it("should resolve scope via CollectionScopeService with Shutter token", async () => {
      await service.enrichAuthResponse(mockShutterResponse);

      expect(collectionScopeService.resolveForJwt).toHaveBeenCalledWith(
        "shutter-jwt-token",
      );
    });

    it("should resolve environment via ApertureWebSocketClientService", async () => {
      await service.enrichAuthResponse(mockShutterResponse);

      expect(apertureClient.getEnvironment).toHaveBeenCalledWith(
        42,
        "env-uuid-123",
      );
    });

    it("should have numeric defaultCollectionId and numeric array visibleCollections", async () => {
      await service.enrichAuthResponse(mockShutterResponse);

      const payload = (jwtService.signAsync as jest.Mock).mock.calls[0][0];
      expect(typeof payload.defaultCollectionId).toBe("number");
      expect(Array.isArray(payload.visibleCollections)).toBe(true);
      payload.visibleCollections.forEach((id: unknown) => {
        expect(typeof id).toBe("number");
      });
    });

    it("should ensure defaultCollectionId is contained in visibleCollections", async () => {
      await service.enrichAuthResponse(mockShutterResponse);

      const payload = (jwtService.signAsync as jest.Mock).mock.calls[0][0];
      if (payload.defaultCollectionId != null) {
        expect(payload.visibleCollections).toContain(
          payload.defaultCollectionId,
        );
      }
    });

    it("should clear defaultCollectionId if not in visibleCollections", async () => {
      collectionScopeService.resolveForJwt.mockResolvedValue({
        visibleCollections: [200, 201],
        defaultCollectionId: 999, // not in the list
        activeEnvironmentId: "env-uuid-123",
      });

      await service.enrichAuthResponse(mockShutterResponse);

      const payload = (jwtService.signAsync as jest.Mock).mock.calls[0][0];
      expect(payload.defaultCollectionId).toBeNull();
    });

    it("should omit environmentId when environment resolution fails", async () => {
      apertureClient.getEnvironment.mockRejectedValue(
        new Error("Aperture unreachable"),
      );
      collectionScopeService.resolveForJwt.mockResolvedValue({
        visibleCollections: [100, 101, 102],
        defaultCollectionId: 100,
        activeEnvironmentId: null,
      });

      await service.enrichAuthResponse(mockShutterResponse);

      const payload = (jwtService.signAsync as jest.Mock).mock.calls[0][0];
      expect(payload).not.toHaveProperty("environmentId");
    });

    it("should fall back gracefully when collection scope resolution fails", async () => {
      collectionScopeService.resolveForJwt.mockRejectedValue(
        new Error("Archivist unavailable"),
      );

      const result = await service.enrichAuthResponse(mockShutterResponse);

      expect(result.access_token).toBe("enriched-jwt-token");
      const payload = (jwtService.signAsync as jest.Mock).mock.calls[0][0];
      expect(payload.visibleCollections).toEqual([]);
      expect(payload.defaultCollectionId).toBeNull();
    });

    it("should not derive claims from client input", async () => {
      // Claims come from server-side resolution, not from the Shutter JWT contents
      await service.enrichAuthResponse(mockShutterResponse);

      // Verify scope was resolved via services, not parsed from the JWT
      expect(collectionScopeService.resolveForJwt).toHaveBeenCalledTimes(1);
      expect(apertureClient.getEnvironment).toHaveBeenCalledTimes(1);
    });

    it("should handle admin users correctly", async () => {
      const adminResponse: ShutterAuthResponse = {
        ...mockShutterResponse,
        user: { ...mockShutterResponse.user, is_admin: true },
      };

      await service.enrichAuthResponse(adminResponse);

      const payload = (jwtService.signAsync as jest.Mock).mock.calls[0][0];
      expect(payload.admin).toBe(true);
    });

    it("should persist resolved active environment in user settings", async () => {
      await service.enrichAuthResponse(mockShutterResponse);

      expect(shutterClient.updateUserSettings).toHaveBeenCalledWith(
        "shutter-jwt-token",
        { active_environment_id: "env-uuid-123" },
      );
    });

    it("should honor forcedEnvironmentId override during environment switch", async () => {
      apertureClient.getEnvironment.mockResolvedValue({ id: "env-b" });

      await service.enrichAuthResponse(mockShutterResponse, {
        forcedEnvironmentId: "env-b",
      });

      expect(apertureClient.getEnvironment).toHaveBeenCalledWith(42, "env-b");

      const payload = (jwtService.signAsync as jest.Mock).mock.calls[0][0];
      expect(payload.environmentId).toBe("env-b");
    });
  });
});
