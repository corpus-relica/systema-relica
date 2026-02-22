import { Module } from "@nestjs/common";
import { RoleDefinitionModule } from "./definition/definition.module";
import { RoleIndividualModule } from "./individual/role-individual.module";
import { RoleKnowledgeModule } from "./knowledge/knowledge.module";
import { RoleRequirementsModule } from "./requirements/requirements.module";

/**
 * Role Domain Module
 * Aggregates all knowledge orders for role domain
 * Now includes four knowledge orders: definition, individual (stub), knowledge, requirements
 * Part of domains-first architecture refactoring
 */
@Module({
  imports: [
    RoleDefinitionModule,
    RoleIndividualModule, // Stub module for consistency
    RoleKnowledgeModule,
    RoleRequirementsModule,
  ],
  exports: [
    RoleDefinitionModule,
    RoleIndividualModule,
    // Future: Export other modules when implemented
  ],
})
export class RoleModule {}
