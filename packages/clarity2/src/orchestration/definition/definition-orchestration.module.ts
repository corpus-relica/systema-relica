import { Module } from "@nestjs/common";
import { ReadersModule } from "./readers/readers.module";
import { ValidationModule } from "./validation/validation.module";

@Module({
  imports: [ReadersModule, ValidationModule],
  exports: [ReadersModule, ValidationModule],
})
export class DefinitionOrchestrationModule {}
