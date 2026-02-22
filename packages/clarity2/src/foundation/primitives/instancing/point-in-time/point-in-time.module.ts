import { Module } from "@nestjs/common";
import { PointInTimeWriter } from "./point-in-time.writer";
import { PointInTimeReader } from "./point-in-time.reader";
import { CoreModule } from "../../../core/core.module";

@Module({
  imports: [CoreModule],
  providers: [PointInTimeWriter, PointInTimeReader],
  exports: [PointInTimeWriter, PointInTimeReader],
})
export class PointInTimeModule {}
