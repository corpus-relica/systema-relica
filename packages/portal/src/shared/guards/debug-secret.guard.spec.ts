import { ExecutionContext, ForbiddenException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, TestingModule } from "@nestjs/testing";
import { DebugSecretGuard } from "./debug-secret.guard";

describe("DebugSecretGuard", () => {
  let guard: DebugSecretGuard;
  let configService: jest.Mocked<ConfigService>;

  function mockContext(headers: Record<string, string> = {}): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ headers }),
      }),
    } as unknown as ExecutionContext;
  }

  function settings(values: Record<string, string | undefined>) {
    configService.get.mockImplementation((key: string) => values[key]);
  }

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DebugSecretGuard,
        {
          provide: ConfigService,
          useValue: { get: jest.fn() },
        },
      ],
    }).compile();

    guard = module.get(DebugSecretGuard);
    configService = module.get(ConfigService);
  });

  it("should allow request with valid debug secret", () => {
    settings({ DEBUG_SECRET: "my-secret" });
    const context = mockContext({ "x-debug-secret": "my-secret" });

    expect(guard.canActivate(context)).toBe(true);
  });

  it("should reject request with wrong debug secret", () => {
    settings({ DEBUG_SECRET: "my-secret" });
    const context = mockContext({ "x-debug-secret": "wrong-secret" });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context)).toThrow("Invalid debug secret");
  });

  it("should reject request with missing header", () => {
    settings({ DEBUG_SECRET: "my-secret" });
    const context = mockContext({});

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context)).toThrow("Invalid debug secret");
  });

  it("should reject when DEBUG_SECRET env var is not set", () => {
    settings({});
    const context = mockContext({ "x-debug-secret": "anything" });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context)).toThrow(
      "Debug endpoints are disabled",
    );
  });

  it("should reject when DEBUG_SECRET is empty string", () => {
    settings({ DEBUG_SECRET: "" });
    const context = mockContext({ "x-debug-secret": "" });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context)).toThrow(
      "Debug endpoints are disabled",
    );
  });

  it("should ignore VITE_DEBUG_SECRET", () => {
    settings({ VITE_DEBUG_SECRET: "old-secret" });
    const context = mockContext({ "x-debug-secret": "old-secret" });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    expect(() => guard.canActivate(context)).toThrow(
      "Debug endpoints are disabled (DEBUG_SECRET not configured)",
    );
  });
});
