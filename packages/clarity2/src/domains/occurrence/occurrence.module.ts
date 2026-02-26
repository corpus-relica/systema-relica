import { Module } from "@nestjs/common";
import { OccurrenceDefinitionModule } from "./definition/definition.module";
import { OccurrenceIndividualModule } from "./individual/occurrence-individual.module";
import { OccurrenceKnowledgeModule } from "./knowledge/knowledge.module";
import { OccurrenceRequirementsModule } from "./requirements/requirements.module";

/**
 * Occurrence Domain Module
 * Aggregates all four knowledge orders for occurrence domain
 */
@Module({
  imports: [
    OccurrenceDefinitionModule,
    OccurrenceIndividualModule,
    OccurrenceKnowledgeModule,
    OccurrenceRequirementsModule,
  ],
  exports: [
    OccurrenceDefinitionModule,
    OccurrenceIndividualModule,
    // Knowledge and Requirements modules exported when fully implemented
  ],
})
export class OccurrenceModule {}
