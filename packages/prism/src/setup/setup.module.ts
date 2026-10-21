import { Module, forwardRef } from "@nestjs/common";
import { SetupService } from "./setup.service";
import { ShutterClient } from "./shutter.client";
import { BatchModule } from "../batch/batch.module";
import { CacheModule } from "../cache/cache.module";
import {
  ApertureSocketClient,
  ArchivistSocketClient,
} from "@relica/websocket-clients";

@Module({
  imports: [forwardRef(() => BatchModule), forwardRef(() => CacheModule)],
  providers: [
    SetupService,
    ShutterClient,
    ApertureSocketClient,
    ArchivistSocketClient,
  ],
  exports: [SetupService],
})
export class SetupModule {}
