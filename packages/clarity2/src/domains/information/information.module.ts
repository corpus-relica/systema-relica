import { Module } from "@nestjs/common";
import { InformationDefinitionModule } from "./definition/definition.module";
import { InformationIndividualModule } from "./individual/information-individual.module";

/**
 * Information Domain Module
 * Aggregates knowledge orders for the information domain (970002).
 * Read-only for now (#885) — definition + individual readers, no writers.
 */
@Module({
  imports: [InformationDefinitionModule, InformationIndividualModule],
  exports: [InformationDefinitionModule, InformationIndividualModule],
})
export class InformationModule {}
