import { Module } from "@nestjs/common";
import { PeriodInTimeWriter } from "./period-in-time.writer";
import { PeriodInTimeReader } from "./period-in-time.reader";
import { CoreModule } from "../../../core/core.module";

@Module({
  imports: [CoreModule],
  providers: [PeriodInTimeWriter, PeriodInTimeReader],
  exports: [PeriodInTimeWriter, PeriodInTimeReader],
})
export class PeriodInTimeModule {}
