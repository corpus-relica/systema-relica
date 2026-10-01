import { Module } from "@nestjs/common";
import { CoreModule } from "../../../core/core.module";
import { DateWriter } from "./date.writer";

@Module({
  imports: [CoreModule],
  providers: [DateWriter],
  exports: [DateWriter],
})
export class DateModule {}
