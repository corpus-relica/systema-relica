import { Module } from "@nestjs/common";
import { CoreModule } from "../../../foundation/core/core.module";
import { StateWriter } from "./state.writer";
import { StateValidator } from "../shared/state.validator";
import { NameReader } from "../../../orchestration/definition/readers/name.reader";

@Module({
  imports: [CoreModule],
  providers: [
    StateWriter,
    StateValidator,
    NameReader, // Provide NameReader directly to avoid circular dependency
  ],
  exports: [StateWriter, StateValidator],
})
export class StateDefinitionModule {}
