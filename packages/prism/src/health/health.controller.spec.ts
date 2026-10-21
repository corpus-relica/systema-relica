import { Test } from "@nestjs/testing";
import { INestApplication } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import * as request from "supertest";
import { HealthController } from "./health.controller";
import { HealthModule } from "./health.module";
import { PostgresService } from "../database/postgres.service";

/**
 * `GET /health` answered 404 because HealthModule never registered its
 * controller (#1383).
 */
describe("GET /health (#1383)", () => {
  let app: INestApplication;
  const postgres = { healthCheck: jest.fn() };

  beforeEach(async () => {
    postgres.healthCheck.mockReset();
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: PostgresService, useValue: postgres }],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it("is registered by HealthModule", () => {
    expect(
      Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, HealthModule),
    ).toContain(HealthController);
  });

  it("answers healthy when Postgres answers", async () => {
    postgres.healthCheck.mockResolvedValue(true);

    const response = await request(app.getHttpServer())
      .get("/health")
      .expect(200);

    expect(response.body).toEqual({
      status: "healthy",
      services: { postgres: true },
      timestamp: expect.any(String),
    });
  });

  it("answers unhealthy when Postgres doesn't", async () => {
    postgres.healthCheck.mockResolvedValue(false);

    const response = await request(app.getHttpServer()).get("/health");

    expect(response.body.status).toBe("unhealthy");
    expect(response.body.services).toEqual({ postgres: false });
  });

  it("answers unhealthy when the check throws", async () => {
    postgres.healthCheck.mockRejectedValue(new Error("pool closed"));

    const response = await request(app.getHttpServer()).get("/health");

    expect(response.body.status).toBe("unhealthy");
  });
});
