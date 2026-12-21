import { Test, TestingModule } from "@nestjs/testing";
import { HttpException, HttpStatus } from "@nestjs/common";
import { AuthService } from "./auth.service";
import { ShutterRestClientService } from "../shared/services/shutter-rest-client.service";
import { ScopedTokenService } from "../shared/services/scoped-token.service";

describe("AuthService.logout", () => {
  let service: AuthService;
  let shutterClient: {
    validateToken: jest.Mock;
    logout: jest.Mock;
  };

  beforeEach(async () => {
    shutterClient = {
      validateToken: jest.fn(),
      logout: jest.fn().mockResolvedValue({ message: "Logged out" }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: ShutterRestClientService,
          useValue: shutterClient,
        },
        {
          provide: ScopedTokenService,
          useValue: {
            enrichAuthResponse: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  const expectHttpError = async (
    execute: () => Promise<any>,
    status: number,
    code: string,
  ) => {
    try {
      await execute();
      throw new Error("Expected HttpException to be thrown");
    } catch (error: any) {
      expect(error).toBeInstanceOf(HttpException);
      expect(error.getStatus()).toBe(status);
      expect(error.getResponse()).toMatchObject({
        success: false,
        code,
      });
    }
  };

  it("rejects missing access token", async () => {
    await expectHttpError(
      () => service.logout(undefined as unknown as string),
      HttpStatus.UNAUTHORIZED,
      "invalid_token",
    );

    expect(shutterClient.validateToken).not.toHaveBeenCalled();
    expect(shutterClient.logout).not.toHaveBeenCalled();
  });

  it("rejects API token bearer as invalid token type", async () => {
    await expectHttpError(
      () => service.logout("srt_123456"),
      HttpStatus.UNAUTHORIZED,
      "invalid_token_type",
    );

    expect(shutterClient.validateToken).not.toHaveBeenCalled();
    expect(shutterClient.logout).not.toHaveBeenCalled();
  });

  it("rejects non-JWT bearer token as invalid token type", async () => {
    await expectHttpError(
      () => service.logout("refresh-token-value"),
      HttpStatus.UNAUTHORIZED,
      "invalid_token_type",
    );

    expect(shutterClient.validateToken).not.toHaveBeenCalled();
    expect(shutterClient.logout).not.toHaveBeenCalled();
  });

  it("rejects invalid access token after validation", async () => {
    shutterClient.validateToken.mockResolvedValueOnce({
      valid: false,
      error: "Invalid token",
    });

    await expectHttpError(
      () => service.logout("a.b.c"),
      HttpStatus.UNAUTHORIZED,
      "invalid_token",
    );

    expect(shutterClient.logout).not.toHaveBeenCalled();
  });

  it("logs out successfully when bearer is a valid access token", async () => {
    shutterClient.validateToken.mockResolvedValueOnce({
      valid: true,
      user: { userId: 42 },
    });

    const result = await service.logout("a.b.c", "refresh-token");

    expect(result).toEqual({ message: "Logged out" });
    expect(shutterClient.validateToken).toHaveBeenCalledWith("a.b.c");
    expect(shutterClient.logout).toHaveBeenCalledWith("a.b.c", "refresh-token");
  });
});

describe("AuthService.switchEnvironment", () => {
  let service: AuthService;
  let shutterClient: { validateToken: jest.Mock; refreshToken: jest.Mock };
  let scopedTokenService: { enrichAuthResponse: jest.Mock };

  beforeEach(async () => {
    shutterClient = { validateToken: jest.fn(), refreshToken: jest.fn() };
    scopedTokenService = {
      enrichAuthResponse: jest.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: ShutterRestClientService, useValue: shutterClient },
        { provide: ScopedTokenService, useValue: scopedTokenService },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  it("keeps the token's username claim", async () => {
    shutterClient.validateToken.mockResolvedValue({
      valid: true,
      user: { userId: 7, username: "hugo", email: "hugo@example.com" },
    });

    await service.switchEnvironment("a.b.c", "env-1");

    const [response] = scopedTokenService.enrichAuthResponse.mock.calls[0];
    expect(response.user.username).toBe("hugo");
  });

  it("does not use the email when the token has no username", async () => {
    shutterClient.validateToken.mockResolvedValue({
      valid: true,
      user: { userId: 7, email: "hugo@example.com" },
    });

    await service.switchEnvironment("a.b.c", "env-1");

    const [response] = scopedTokenService.enrichAuthResponse.mock.calls[0];
    expect(response.user.username).toBe("");
  });
});

describe("AuthService.authenticate", () => {
  it("passes the client address to the Shutter client", async () => {
    const shutterClient = {
      authenticate: jest.fn().mockResolvedValue({ access_token: "raw" }),
    };
    const scopedTokenService = {
      enrichAuthResponse: jest.fn().mockResolvedValue({ access_token: "rich" }),
    };
    const service = new AuthService(
      shutterClient as unknown as ShutterRestClientService,
      scopedTokenService as unknown as ScopedTokenService,
    );

    const answer = await service.authenticate(
      "alice",
      "a password",
      "203.0.113.9",
    );

    expect(shutterClient.authenticate).toHaveBeenCalledWith(
      "alice",
      "a password",
      "203.0.113.9",
    );
    expect(answer).toEqual({ access_token: "rich" });
  });
});
