import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AppController } from "./app.controller";
import { AppService } from "./app.service";
import { SetupModule } from "./setup/setup.module";
import { HealthModule } from "./health/health.module";
import { BatchModule } from "./batch/batch.module";
import { DatabaseModule } from "./database/database.module";
import { WebSocketModule } from "./websocket/websocket.module";
import { ExportModule } from "./export/export.module";
import { ServicesModule } from "./services/services.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ["../../.env", "../../.env.local"],
    }),
    DatabaseModule,
    ServicesModule,
    SetupModule,
    HealthModule,
    BatchModule,
    WebSocketModule,
    ExportModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
