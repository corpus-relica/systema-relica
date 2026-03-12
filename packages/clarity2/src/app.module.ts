import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { GatewayModule } from "./gateway/gateway.module";
import { OrchestrationModule } from "./orchestration/orchestration.module";
import { ValidationModule } from "./validation/validation.module";
import { ModelRetrievalModule } from "./model-retrieval/model-retrieval.module";
import { DomainsModule } from "./domains/domains.module";
import { FoundationModule } from "./foundation/foundation.module";
import { WorkflowModule } from "./workflow/workflow.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [".env.local", ".env"],
    }),
    // Foundation layer
    FoundationModule,
    // Domain modules
    DomainsModule, // All 5 domains (physical-object, aspect, role, relation, occurrence)
    // Gateway layer (API)
    GatewayModule, // Refactored WebSocket gateway with handler delegation
    // Cross-cutting modules
    ModelRetrievalModule, // TODO: Remove after full migration to orchestration readers
    OrchestrationModule,
    ValidationModule, // TODO: Remove after migration to orchestration/definition/validation
    WorkflowModule,
  ],
  controllers: [],
  providers: [],
  exports: [],
})
export class AppModule {}
