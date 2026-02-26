import { Module } from "@nestjs/common";
import { AspectDefinitionModule } from "./definition/definition.module";
import { AspectIndividualModule } from "./individual/aspect-individual.module";
import { AspectKnowledgeModule } from "./knowledge/knowledge.module";
import { AspectRequirementsModule } from "./requirements/requirements.module";

/**
 * Aspect Domain Module
 * Aggregates all knowledge orders for aspect domain
 * Now includes four knowledge orders: definition, individual, knowledge, requirements
 * Part of domains-first architecture refactoring
 */
@Module({
  imports: [
    AspectDefinitionModule,
    AspectIndividualModule,
    AspectKnowledgeModule,
    AspectRequirementsModule,
  ],
  exports: [
    AspectDefinitionModule,
    AspectIndividualModule,
    // Future: Export other modules when implemented
  ],
})
export class AspectModule {}
