import { Module } from '@nestjs/common';
import { ModelValidator } from './model.validator';
import { TypeDetector } from './type.detector';

// Import foundation module for archivist access
import { FoundationModule } from '../../../foundation/foundation.module';

@Module({
  imports: [
    FoundationModule,
  ],
  providers: [
    ModelValidator,
    TypeDetector,
  ],
  exports: [
    ModelValidator,
    TypeDetector,
  ],
})
export class ValidationModule {}