import { Module } from "@nestjs/common";
import { SystemController } from "./system.controller";
import { SystemService } from "./system.service";
import { SharedModule } from "../shared/shared.module";
import { DebugSecretGuard } from "../shared/guards/debug-secret.guard";

@Module({
  imports: [SharedModule],
  controllers: [SystemController],
  providers: [SystemService, DebugSecretGuard],
  exports: [SystemService],
})
export class SystemModule {}
