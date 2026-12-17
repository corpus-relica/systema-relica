import { Module, forwardRef } from "@nestjs/common";
import { SetupService } from "./setup.service";
import { ShutterClient } from "./shutter.client";
import { BatchModule } from "../batch/batch.module";
import { CacheModule } from "../cache/cache.module";
import { ServicesModule } from "../services/services.module";
import { ApertureSocketClient } from "@relica/websocket-clients";

@Module({
  imports: [
    forwardRef(() => BatchModule),
    forwardRef(() => CacheModule),
    ServicesModule,
  ],
  providers: [SetupService, ShutterClient, ApertureSocketClient],
  exports: [SetupService],
})
export class SetupModule {}
