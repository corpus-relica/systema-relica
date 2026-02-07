import { Module } from '@nestjs/common';
import { CoreModule } from './core/core.module';
import { PrimitivesModule } from './primitives/primitives.module';

/**
 * Foundation Module - Root module for foundation layer
 * Aggregates core services and primitive operations
 */
@Module({
  imports: [
    CoreModule,
    PrimitivesModule,
  ],
  exports: [
    CoreModule,
    PrimitivesModule,
  ],
})
export class FoundationModule {}