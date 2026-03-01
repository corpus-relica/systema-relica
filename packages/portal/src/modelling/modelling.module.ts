import { Module } from '@nestjs/common';
import { ModellingController } from './modelling.controller';
import { ModellingService } from './modelling.service';
import { SharedModule } from '../shared/shared.module';
import { WebSocketClientsModule } from '../shared/services/websocket-clients.module';

@Module({
  imports: [SharedModule, WebSocketClientsModule],
  controllers: [ModellingController],
  providers: [ModellingService],
  exports: [ModellingService],
})
export class ModellingModule {}
