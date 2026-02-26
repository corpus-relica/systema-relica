import { Module } from "@nestjs/common";
import { DateWriter } from "./date.writer";

@Module({
  providers: [DateWriter],
  exports: [DateWriter],
})
export class DateModule {}
