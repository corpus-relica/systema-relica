import { Module } from "@nestjs/common";
import { RelationDefinitionModule } from "./definition/definition.module";
import { RelationIndividualModule } from "./individual/relation-individual.module";
import { RelationKnowledgeModule } from "./knowledge/knowledge.module";
import { RelationRequirementsModule } from "./requirements/requirements.module";

/**
 * Relation Domain Module
 * Aggregates all knowledge orders for relation domain
 * Now includes four knowledge orders: definition, individual, knowledge, requirements
 * Part of domains-first architecture refactoring
 */
@Module({
  imports: [
    RelationDefinitionModule,
    RelationIndividualModule,
    RelationKnowledgeModule,
    RelationRequirementsModule,
  ],
  exports: [
    RelationDefinitionModule,
    RelationIndividualModule,
    // Future: Export other modules when implemented
  ],
})
export class RelationModule {}
