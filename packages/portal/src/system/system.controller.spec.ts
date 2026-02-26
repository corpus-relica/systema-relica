import { Test, TestingModule } from "@nestjs/testing";
import { INestApplication, ForbiddenException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as request from "supertest";
import { SystemController } from "./system.controller";
import { SystemService } from "./system.service";
import { DebugSecretGuard } from "../shared/guards/debug-secret.guard";

describe("SystemController (wiring)", () => {
  let app: INestApplication;
  let configService: { get: jest.Mock };
  let systemService: { resetSystem: jest.Mock };

  beforeEach(async () => {
    configService = { get: jest.fn() };
    systemService = {
      resetSystem: jest.fn().mockResolvedValue({ success: true }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [SystemController],
      providers: [
        DebugSecretGuard,
        { provide: ConfigService, useValue: configService },
        { provide: SystemService, useValue: systemService },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  describe("POST /api/prism/debug/reset-system", () => {
    it("should return 403 when DEBUG_SECRET is not configured", async () => {
      configService.get.mockReturnValue(undefined);

      await request(app.getHttpServer())
        .post("/api/prism/debug/reset-system")
        .set("x-debug-secret", "anything")
        .expect(403);
    });

    it("should return 403 when x-debug-secret header is missing", async () => {
      configService.get.mockReturnValue("correct-secret");

      await request(app.getHttpServer())
        .post("/api/prism/debug/reset-system")
        .expect(403);
    });

    it("should return 403 when x-debug-secret header is wrong", async () => {
      configService.get.mockReturnValue("correct-secret");

      await request(app.getHttpServer())
        .post("/api/prism/debug/reset-system")
        .set("x-debug-secret", "wrong-secret")
        .expect(403);
    });

    it("should return 200 when x-debug-secret matches DEBUG_SECRET", async () => {
      configService.get.mockReturnValue("correct-secret");

      await request(app.getHttpServer())
        .post("/api/prism/debug/reset-system")
        .set("x-debug-secret", "correct-secret")
        .expect(201);

      expect(systemService.resetSystem).toHaveBeenCalled();
    });

    it("should not require JWT authentication", async () => {
      configService.get.mockReturnValue("correct-secret");

      // No Authorization header — should still succeed with valid debug secret
      const response = await request(app.getHttpServer())
        .post("/api/prism/debug/reset-system")
        .set("x-debug-secret", "correct-secret");

      expect(response.status).toBe(201);
    });
  });
});
