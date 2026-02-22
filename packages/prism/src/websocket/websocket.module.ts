import { Module } from "@nestjs/common";
import { PrismWebSocketGateway } from "./websocket.gateway";
import { SetupModule } from "../setup/setup.module";
import { CacheModule } from "../cache/cache.module";
import { HealthModule } from "../health/health.module";
import { ExportModule } from "../export/export.module";

@Module({
  imports: [SetupModule, CacheModule, HealthModule, ExportModule],
  providers: [PrismWebSocketGateway],
  exports: [PrismWebSocketGateway],
})
export class WebSocketModule {}
