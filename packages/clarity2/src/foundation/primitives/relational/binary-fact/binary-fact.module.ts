import { Module } from "@nestjs/common";
import { CoreModule } from "../../../core/core.module";
import { BinaryFactWriter } from "./binary-fact.writer";

@Module({
  imports: [CoreModule],
  providers: [BinaryFactWriter],
  exports: [BinaryFactWriter],
})
export class BinaryFactModule {}
