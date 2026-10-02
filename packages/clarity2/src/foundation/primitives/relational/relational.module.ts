import { Module } from "@nestjs/common";
import { BinaryFactModule } from "./binary-fact/binary-fact.module";

/**
 * Relational Primitives Module
 * Aggregates all relational primitive writers (HOW things connect)
 */
@Module({
  imports: [BinaryFactModule],
  exports: [BinaryFactModule],
})
export class RelationalModule {}
