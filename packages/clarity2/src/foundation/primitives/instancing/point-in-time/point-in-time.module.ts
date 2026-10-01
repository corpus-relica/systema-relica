import { Module } from "@nestjs/common";
import { PointInTimeReader } from "./point-in-time.reader";
import { CoreModule } from "../../../core/core.module";

@Module({
  imports: [CoreModule],
  providers: [PointInTimeReader],
  exports: [PointInTimeReader],
})
export class PointInTimeModule {}
