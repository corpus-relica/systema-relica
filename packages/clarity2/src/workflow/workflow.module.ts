import { Module } from "@nestjs/common";
import { ArchivistModule } from "../foundation/core/archivist/archivist.module";
import { OrchestrationModule } from "../orchestration/orchestration.module";
import {
  ModellingRuntimeProvider,
  MODELLING_RUNTIME,
} from "./session/modelling-runtime.provider";

@Module({
  imports: [ArchivistModule, OrchestrationModule],
  providers: [ModellingRuntimeProvider],
  exports: [MODELLING_RUNTIME],
})
export class WorkflowModule {}
