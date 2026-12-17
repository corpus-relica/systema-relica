import { Module } from "@nestjs/common";
import { EnvironmentController } from "./environment.controller";
import { EnvironmentService } from "./environment.service";
import { EnvironmentManagementController } from "./environment-management.controller";
import { EnvironmentManagementService } from "./environment-management.service";
import { SharedModule } from "../shared/shared.module";

@Module({
  imports: [SharedModule],
  controllers: [EnvironmentController, EnvironmentManagementController],
  providers: [EnvironmentService, EnvironmentManagementService],
  exports: [EnvironmentService],
})
export class EnvironmentModule {}
