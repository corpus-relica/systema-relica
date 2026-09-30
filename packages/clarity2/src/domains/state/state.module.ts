import { Module } from "@nestjs/common";
import { StateDefinitionModule } from "./definition/definition.module";

/**
 * State Domain Module
 * The definition order only: the Kind of State form's writer (#1115). A
 * state reader is #1155; an individual state is what `enterState` writes
 * (#1120).
 */
@Module({
  imports: [StateDefinitionModule],
  exports: [StateDefinitionModule],
})
export class StateModule {}
