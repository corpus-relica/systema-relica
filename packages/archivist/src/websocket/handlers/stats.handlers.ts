import { Injectable } from "@nestjs/common";
import {
  ADMIN_REQUIRED_MESSAGE,
  StatsGetPayloadSchema,
  StatsRunSweepPayloadSchema,
  type StatsSnapshot,
  type StatsSweepResult,
} from "@relica/websocket-contracts";
import { StatsCountersService } from "../../stats/stats-counters.service";
import { StatsChecksService } from "../../stats/stats-checks.service";
import { StatsSweepsService } from "../../stats/stats-sweeps.service";
import { TaxonomyRebuildService } from "../../cache/taxonomy-rebuild.service";

/**
 * Dashboard stats (#1043). Routed on ArchivistGateway, like every handler:
 * decorators on handler classes are inert. Errors propagate, so the
 * gateway answers them as errors.
 */
@Injectable()
export class StatsHandlers {
  constructor(
    private readonly counters: StatsCountersService,
    private readonly checks: StatsChecksService,
    private readonly sweeps: StatsSweepsService,
    private readonly rebuild: TaxonomyRebuildService,
  ) {}

  async handleGet(payload: unknown): Promise<StatsSnapshot> {
    const parsed = StatsGetPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error(
        "stats:get needs { checks: [{ name, maxAge }], sweeps?, callerScope }",
      );
    }
    const { checks, sweeps, callerScope } = parsed.data;
    const [counters, checked, swept] = await Promise.all([
      this.counters.read(callerScope),
      this.checks.get(checks),
      this.sweeps.read(sweeps ?? [], callerScope),
    ]);
    return {
      counters,
      checks: checked,
      sweeps: swept,
      rebuild: this.rebuild.status(),
    };
  }

  /** Admins only: Portal checks the session, and this checks again. */
  async handleRunSweep(payload: unknown): Promise<StatsSweepResult> {
    const parsed = StatsRunSweepPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new Error("stats:run-sweep needs { name, callerScope }");
    }
    if (parsed.data.callerScope.isAdmin !== true) {
      throw new Error(ADMIN_REQUIRED_MESSAGE);
    }
    return this.sweeps.run(parsed.data.name, parsed.data.callerScope);
  }
}
