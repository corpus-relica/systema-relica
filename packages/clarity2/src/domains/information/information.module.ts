import { Module } from "@nestjs/common";
import { InformationDefinitionModule } from "./definition/definition.module";
import { InformationIndividualModule } from "./individual/information-individual.module";

/**
 * Information Domain Module
 * Aggregates knowledge orders for the information domain (970002): the
 * definition and individual readers (#885) and the writers of the Kind of
 * Information (#1116), Qualify Information (#1123) and Information (#1121)
 * forms. A piece of information is a kind of information (#1121), so no
 * writer makes individual information.
 */
@Module({
  imports: [InformationDefinitionModule, InformationIndividualModule],
  exports: [InformationDefinitionModule, InformationIndividualModule],
})
export class InformationModule {}
