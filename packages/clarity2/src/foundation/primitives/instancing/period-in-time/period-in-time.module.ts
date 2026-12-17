import { Module } from "@nestjs/common";
import { PeriodInTimeReader } from "./period-in-time.reader";
import { CoreModule } from "../../../core/core.module";

@Module({
  imports: [CoreModule],
  providers: [PeriodInTimeReader],
  exports: [PeriodInTimeReader],
})
export class PeriodInTimeModule {}
