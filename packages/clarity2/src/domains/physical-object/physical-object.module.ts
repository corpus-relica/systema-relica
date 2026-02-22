import { Module } from "@nestjs/common";
import { PhysicalObjectDefinitionModule } from "./definition/definition.module";
import { PhysicalObjectIndividualModule } from "./individual/physical-object-individual.module";
import { PhysicalObjectKnowledgeModule } from "./knowledge/knowledge.module";
import { PhysicalObjectRequirementsModule } from "./requirements/requirements.module";

/**
 * Physical Object Domain Module
 * Aggregates all knowledge orders for physical object domain
 * Now includes four knowledge orders: definition, individual, knowledge, requirements
 * Part of domains-first architecture refactoring
 */
@Module({
  imports: [
    PhysicalObjectDefinitionModule,
    PhysicalObjectIndividualModule,
    PhysicalObjectKnowledgeModule,
    PhysicalObjectRequirementsModule,
  ],
  exports: [
    PhysicalObjectDefinitionModule,
    PhysicalObjectIndividualModule,
    // Future: Export other modules when implemented
  ],
})
export class PhysicalObjectModule {}
