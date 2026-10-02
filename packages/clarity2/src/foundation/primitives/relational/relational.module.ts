import { Module } from "@nestjs/common";
import { BinaryFactModule } from "./binary-fact/binary-fact.module";
import { NameModule } from "./name/name.module";

/**
 * Relational Primitives Module
 * Aggregates all relational primitive writers (HOW things connect)
 */
@Module({
  imports: [BinaryFactModule, NameModule],
  exports: [BinaryFactModule, NameModule],
})
export class RelationalModule {}
