import { Module } from "@nestjs/common";
import { StateDefinitionModule } from "./definition/definition.module";

/**
 * State Domain Module
 * The definition order only: the writer of the Kind of State form (#1115)
 * and the Individual State form (#1120). A state reader is #1155.
 */
@Module({
  imports: [StateDefinitionModule],
  exports: [StateDefinitionModule],
})
export class StateModule {}
