import { Module } from '@nestjs/common';
import { ReadersModule } from './readers/readers.module';
import { WritersModule } from './writers/writers.module';
import { ValidationModule } from './validation/validation.module';

@Module({
  imports: [
    ReadersModule,
    WritersModule,
    ValidationModule,
  ],
  exports: [
    ReadersModule,
    WritersModule,
    ValidationModule,
  ],
})
export class DefinitionOrchestrationModule {}