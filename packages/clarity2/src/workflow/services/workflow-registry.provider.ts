import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { createRegistry, WorkflowRegistry } from '@corpus-relica/reflex';
import {
  registerGellishWorkflows,
  workflowMetadata,
} from '../definitions/workflow-defs';

@Injectable()
export class WorkflowRegistryProvider implements OnModuleInit {
  private readonly logger = new Logger(WorkflowRegistryProvider.name);
  private registry: WorkflowRegistry;

  onModuleInit(): void {
    this.registry = createRegistry();
    registerGellishWorkflows(this.registry);
    this.logger.log(
      `Workflow registry initialized with ${this.registry.list().length} workflows`,
    );
  }

  getRegistry(): WorkflowRegistry {
    return this.registry;
  }

  listWorkflows(): Record<
    string,
    { id: string; name: string; description: string; stepCount: number }
  > {
    return workflowMetadata;
  }
}
