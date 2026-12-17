import { Module } from "@nestjs/common";
import { GraphModule } from "../graph/graph.module";
import { CoreModule } from "../core/core.module";
import { StatsCountersService } from "./stats-counters.service";
import { StatsChecksService } from "./stats-checks.service";
import { StatsSweepsService } from "./stats-sweeps.service";

/**
 * Dashboard stats (#1043): Archivist describing its own data. Counters
 * follow the change and deletion announcements; nothing here runs on a
 * timer.
 */
@Module({
  imports: [GraphModule, CoreModule],
  providers: [StatsCountersService, StatsChecksService, StatsSweepsService],
  exports: [StatsCountersService, StatsChecksService, StatsSweepsService],
})
export class StatsModule {}
