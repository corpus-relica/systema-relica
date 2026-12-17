import { Module } from "@nestjs/common";
import { CollectionModule } from "./collection/collection.module";
import { DateModule } from "./date/date.module";
import { PointInTimeModule } from "./point-in-time/point-in-time.module";
import { PeriodInTimeModule } from "./period-in-time/period-in-time.module";

/**
 * Instancing Primitives Module
 * Aggregates all instancing primitive writers (WHAT gets created)
 */
@Module({
  imports: [
    CollectionModule,
    DateModule,
    PointInTimeModule,
    PeriodInTimeModule,
  ],
  exports: [
    CollectionModule,
    DateModule,
    PointInTimeModule,
    PeriodInTimeModule,
  ],
})
export class InstancingModule {}
