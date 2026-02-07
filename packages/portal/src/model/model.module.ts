import { Module } from "@nestjs/common";
import { ModelController } from "./model.controller";
import { ModelService } from "./model.service";
import { SharedModule } from "../shared/shared.module";
import { WebSocketClientsModule } from "../shared/services/websocket-clients.module";

@Module({
  imports: [SharedModule, WebSocketClientsModule],
  controllers: [ModelController],
  providers: [ModelService],
  exports: [ModelService],
})
export class ModelModule {}
