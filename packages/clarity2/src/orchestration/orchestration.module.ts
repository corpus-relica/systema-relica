import { Module } from "@nestjs/common";
import { FactOrchestrationService } from "./fact-orchestration.service";
import { TemporalCompatibilityService } from "./temporal-compatibility.service";
import { ValidationModule } from "../validation/validation.module";
import { ModelRetrievalModule } from "../model-retrieval/model-retrieval.module";
import { DomainsModule } from "../domains/domains.module";
import { FoundationModule } from "../foundation/foundation.module";

// New orchestration modules
import { DefinitionOrchestrationModule } from "./definition/definition-orchestration.module";
import { KnowledgeOrchestrationModule } from "./knowledge/knowledge-orchestration.module";
import { RequirementsOrchestrationModule } from "./requirements/requirements-orchestration.module";

/**
 * OrchestrationModule - Main orchestration module
 *
 * This module consolidates all orchestration concerns across the three Gellish orders:
 * - Definition Order: Model reading, writing, and validation
 * - Knowledge Order: Knowledge operations (future implementation)
 * - Requirements Order: Requirements management (future implementation)
 *
 * The module maintains backward compatibility while transitioning to the new structure.
 */
@Module({
  imports: [
    // New orchestration structure
    DefinitionOrchestrationModule,
    KnowledgeOrchestrationModule,
    RequirementsOrchestrationModule,

    // Core modules
    FoundationModule,
    ValidationModule,
    ModelRetrievalModule,
    DomainsModule, // All domain modules (physical-object, aspect, role, relation, occurrence)
  ],
  providers: [
    FactOrchestrationService, // Maintain backward compatibility
    TemporalCompatibilityService, // Routes to temporal primitives
  ],
  exports: [
    FactOrchestrationService,
    DefinitionOrchestrationModule,
    KnowledgeOrchestrationModule,
    RequirementsOrchestrationModule,
  ],
})
export class OrchestrationModule {}
