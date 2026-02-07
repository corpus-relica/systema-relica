import { Module } from '@nestjs/common';
import { RelationalModule } from './relational/relational.module';
import { InstancingModule } from './instancing/instancing.module';

/**
 * Primitives Module - Aggregates all primitive operations
 * Including relational (binary-fact, classification) and 
 * instancing (collection, date, point-in-time, period-in-time) primitives
 */
@Module({
  imports: [
    RelationalModule,
    InstancingModule,
  ],
  exports: [
    RelationalModule,
    InstancingModule,
  ],
})
export class PrimitivesModule {}