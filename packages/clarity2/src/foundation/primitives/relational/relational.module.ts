import { Module } from '@nestjs/common';
import { BinaryFactModule } from './binary-fact/binary-fact.module';
import { ClassificationModule } from './classification/classification.module';

/**
 * Relational Primitives Module
 * Aggregates all relational primitive writers (HOW things connect)
 */
@Module({
  imports: [
    BinaryFactModule,
    ClassificationModule,
  ],
  exports: [
    BinaryFactModule,
    ClassificationModule,
  ],
})
export class RelationalModule {}