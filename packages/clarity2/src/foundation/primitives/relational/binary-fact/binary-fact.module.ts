import { Module } from "@nestjs/common";
import { BinaryFactWriter } from "./binary-fact.writer";

@Module({
  providers: [BinaryFactWriter],
  exports: [BinaryFactWriter],
})
export class BinaryFactModule {}
