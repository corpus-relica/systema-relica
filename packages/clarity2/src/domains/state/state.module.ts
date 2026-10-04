import { Module } from "@nestjs/common";
import { StateDefinitionModule } from "./definition/definition.module";
import { StateIndividualModule } from "./individual/state-individual.module";

/**
 * State Domain Module
 * The definition order: the kind reader (#1155) and the writer of the Kind
 * of State form (#1115) and the Individual State form (#1120). The
 * individual order: the individual state reader (#1155).
 */
@Module({
  imports: [StateDefinitionModule, StateIndividualModule],
  exports: [StateDefinitionModule, StateIndividualModule],
})
export class StateModule {}
