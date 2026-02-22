import { Module } from "@nestjs/common";
import { ClassificationWriter } from "./classification.writer";

@Module({
  providers: [ClassificationWriter],
  exports: [ClassificationWriter],
})
export class ClassificationModule {}
