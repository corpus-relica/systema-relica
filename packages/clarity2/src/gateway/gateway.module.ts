import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";

// Gateway
import { EventsGateway } from "./events.gateway";

// Handlers
import { DefinitionReadHandlers } from "./handlers/definition/read.handlers";
import { DefinitionWriteHandlers } from "./handlers/definition/write.handlers";
import { UtilityHandlers } from "./handlers/utility.handlers";
import { WorkflowHandlers } from "./handlers/workflow/workflow.handlers";
import { SessionHandlers } from "./handlers/session/session.handlers";

// Interceptors
import {
  LoggingInterceptor,
  PerformanceInterceptor,
  ErrorTransformInterceptor,
} from "./interceptors";

// Import required modules
import { OrchestrationModule } from "../orchestration/orchestration.module";
import { ModelRetrievalModule } from "../model-retrieval/model-retrieval.module";
import { FoundationModule } from "../foundation/foundation.module";
import { WorkflowModule } from "../workflow/workflow.module";

/**
 * Gateway Module
 *
 * Centralizes all WebSocket gateway functionality including:
 * - Main gateway service
 * - Handler services (read, write, utility)
 * - Custom decorators
 * - Interceptors
 *
 * This module serves as the API layer for Clarity2, delegating
 * all business logic to domain and orchestration services.
 */
@Module({
  imports: [OrchestrationModule, ModelRetrievalModule, FoundationModule, WorkflowModule],
  providers: [
    // Gateway
    EventsGateway,

    // Handlers
    DefinitionReadHandlers,
    DefinitionWriteHandlers,
    UtilityHandlers,
    WorkflowHandlers,
    SessionHandlers,

    // Global Interceptors (applied to all gateway handlers)
    {
      provide: APP_INTERCEPTOR,
      useClass: ErrorTransformInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: PerformanceInterceptor,
    },
  ],
  exports: [EventsGateway],
})
export class GatewayModule {}
