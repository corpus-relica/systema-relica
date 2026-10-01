import { Module } from "@nestjs/common";
import { CoreModule } from "../../foundation/core/core.module";
import { TemporalEntityWriter } from "./temporal-entity.writer";

/**
 * Temporal Entity Domain Module: the Create Temporal Entity form's writer
 * (#1126), one point or one standalone period in time.
 */
@Module({
  imports: [CoreModule],
  providers: [TemporalEntityWriter],
  exports: [TemporalEntityWriter],
})
export class TemporalEntityModule {}
