import { Module } from "@nestjs/common";
import { HealthController } from "./health.controller";

/**
 * `GET /health`: whether Prism can reach Postgres. The controller was never
 * registered, so the route answered 404 (#1383). PostgresService comes from
 * the global DatabaseModule.
 */
@Module({
  controllers: [HealthController],
})
export class HealthModule {}
