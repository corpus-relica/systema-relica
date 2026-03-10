import { Module } from '@nestjs/common';
import { ArchivistModule } from '../foundation/core/archivist/archivist.module';
import { WorkflowRegistryProvider } from './services/workflow-registry.provider';
import { WorkflowSessionService } from './services/workflow-session.service';
import { WorkflowStateMapper } from './services/workflow-state-mapper';

@Module({
  imports: [ArchivistModule],
  providers: [
    WorkflowRegistryProvider,
    WorkflowSessionService,
    WorkflowStateMapper,
  ],
  exports: [WorkflowSessionService],
})
export class WorkflowModule {}
