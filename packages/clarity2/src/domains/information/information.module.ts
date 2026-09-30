import { Module } from "@nestjs/common";
import { InformationDefinitionModule } from "./definition/definition.module";
import { InformationIndividualModule } from "./individual/information-individual.module";

/**
 * Information Domain Module
 * Aggregates knowledge orders for the information domain (970002): the
 * definition and individual readers (#885) and the Kind of Information
 * form's writer (#1116). An individual piece of information is written by
 * InformationWriter (foundation/primitives/instancing/information).
 */
@Module({
  imports: [InformationDefinitionModule, InformationIndividualModule],
  exports: [InformationDefinitionModule, InformationIndividualModule],
})
export class InformationModule {}
