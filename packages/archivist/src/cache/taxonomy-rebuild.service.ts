import { Injectable, Logger } from "@nestjs/common";
import { Redis } from "ioredis";
import { InjectRedis } from "@nestjs-modules/ioredis";
import {
  StatsLastRebuildSchema,
  type StatsLastRebuild,
  type TaxonomyRebuildStatus,
} from "@relica/websocket-contracts";

import { GraphServicePg } from "../graph/graph.service.pg";
import {
  LinearizationService,
  LineageC3Error,
} from "../linearization/linearization.service";
import { lineageKey, subtypesKey, TAXONOMY_REL_TYPES } from "./cache.service";
import { Uid } from "@relica/types";

const PAGE_SIZE = 500;
const CONCURRENCY = 8;
const WRITE_BATCH = 500;
const SADD_BATCH = 1000;
const TMP_PREFIX = "rlc:rebuild:subtypes:";
/** How the last rebuild ended, for the dashboard (#1043). */
export const LAST_REBUILD_KEY = "rlc:stats:last-rebuild";

/**
 * Full build of the taxonomy caches (#1047): bootstrap after a seed or a
 * snapshot restore, and the one-time cleanup. Routine maintenance is
 * CacheService.reconcile on every write path, never this.
 *
 * Every lineage is computed with the same `calculateLineage` the write path
 * uses, so a rebuild and write-path maintenance produce the same keys.
 * - Computing runs first and writes nothing. A failed query fails the whole
 *   job with Redis untouched. An entity with no C3 lineage is reported and
 *   gets no key; the job carries on.
 * - Writing replaces each lineage in a MULTI and swaps each subtypes set in
 *   through a temporary key, so readers never see an empty set.
 * - Pruning removes lineage and subtypes keys that no taxonomy fact implies.
 *
 * One job at a time. Writes made while a job runs can be overwritten by its
 * snapshot; run it when the graph is quiet.
 */
@Injectable()
export class TaxonomyRebuildService {
  private readonly logger = new Logger(TaxonomyRebuildService.name);
  private state: TaxonomyRebuildStatus = TaxonomyRebuildService.idle();
  private job: Promise<void> = Promise.resolve();

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly linearization: LinearizationService,
    @InjectRedis() private readonly redis: Redis,
  ) {}

  private static idle(): TaxonomyRebuildStatus {
    return {
      status: "idle",
      processed: 0,
      total: 0,
      progress: 0,
      c3Errors: [],
      c3Fallbacks: [],
    };
  }

  status(): TaxonomyRebuildStatus {
    return {
      ...this.state,
      c3Errors: [...this.state.c3Errors],
      c3Fallbacks: [...this.state.c3Fallbacks],
    };
  }

  /** Start a rebuild, or report the one already running. */
  start(): TaxonomyRebuildStatus {
    if (this.state.status !== "running") {
      this.state = {
        ...TaxonomyRebuildService.idle(),
        status: "running",
        phase: "computing",
        startedAt: new Date().toISOString(),
      };
      this.job = this.run();
    }
    return this.status();
  }

  /** The status once the current job has finished. */
  async finished(): Promise<TaxonomyRebuildStatus> {
    await this.job;
    return this.status();
  }

  private async run(): Promise<void> {
    try {
      const lineages = await this.computeLineages();

      const subtypes = new Map<Uid, Uid[]>();
      for (const [uid, lineage] of lineages) {
        for (const ancestor of lineage.slice(1)) {
          if (ancestor === uid) continue;
          if (!subtypes.has(ancestor)) subtypes.set(ancestor, []);
          subtypes.get(ancestor)!.push(uid);
        }
      }

      this.state.phase = "writing";
      this.state.progress = 70;
      await this.writeLineages(lineages);
      await this.writeSubtypes(subtypes);

      this.state.phase = "pruning";
      this.state.progress = 90;
      const staleKeysRemoved = await this.prune(lineages, subtypes);

      this.state = {
        ...this.state,
        status: "complete",
        phase: undefined,
        progress: 100,
        lineageKeys: lineages.size,
        subtypesKeys: subtypes.size,
        staleKeysRemoved,
        finishedAt: new Date().toISOString(),
      };
      this.logger.log(
        `Taxonomy rebuild complete: ${lineages.size} lineages, ${subtypes.size} subtypes sets, ` +
          `${staleKeysRemoved} stale keys removed, ${this.state.c3Errors.length} without a lineage (a cycle), ` +
          `${this.state.c3Fallbacks.length} ordered without C3`,
      );
    } catch (error) {
      this.state = {
        ...this.state,
        status: "error",
        error: error instanceof Error ? error.message : String(error),
        finishedAt: new Date().toISOString(),
      };
      this.logger.error("Taxonomy rebuild failed", error);
    }
    await this.remember();
  }

  /**
   * Keep how this rebuild ended in Redis, so the dashboard still knows after
   * a restart (#1043). The rebuild's outcome doesn't depend on it.
   */
  private async remember() {
    const state = this.state;
    const last: StatsLastRebuild = {
      status: state.status === "complete" ? "complete" : "error",
      startedAt: state.startedAt ?? null,
      finishedAt: state.finishedAt ?? new Date().toISOString(),
      lineageKeys: state.lineageKeys ?? null,
      subtypesKeys: state.subtypesKeys ?? null,
      c3Errors: state.c3Errors.length,
      c3Fallbacks: state.c3Fallbacks.length,
      error: state.error ?? null,
    };
    try {
      await this.redis.set(LAST_REBUILD_KEY, JSON.stringify(last));
    } catch (error) {
      this.logger.warn(`Couldn't keep the rebuild's outcome: ${error}`);
    }
  }

  /** How the last rebuild ended, in this process or an earlier one. */
  async lastRebuild(): Promise<StatsLastRebuild | null> {
    const stored = await this.redis.get(LAST_REBUILD_KEY);
    if (!stored) return null;
    const parsed = StatsLastRebuildSchema.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : null;
  }

  /** Every taxonomy lh and its lineage, keyset-paginated. Writes nothing. */
  private async computeLineages(): Promise<Map<Uid, Uid[]>> {
    const [{ n }] = await this.graphService.execQuery<{ n: number }>(
      "SELECT count(DISTINCT lh_object_uid)::int AS n FROM facts WHERE rel_type_uid = ANY($1::text[])",
      [TAXONOMY_REL_TYPES],
    );
    this.state.total = n;

    const lineages = new Map<Uid, Uid[]>();
    // Keyset pages in the column's own order (text, collation "C"): any
    // total order pages, and the first page starts from no key ('' sorts
    // before every UID, '#' numbers included; '0' would skip them).
    let after = "";
    for (;;) {
      const page = await this.graphService.execQuery<{ lh_object_uid: Uid }>(
        `SELECT DISTINCT lh_object_uid FROM facts
         WHERE rel_type_uid = ANY($1::text[]) AND lh_object_uid > $2::text
         ORDER BY lh_object_uid LIMIT $3`,
        [TAXONOMY_REL_TYPES, after, PAGE_SIZE],
      );
      if (page.length === 0) break;
      const uids: Uid[] = page.map((row) => row.lh_object_uid);

      for (let i = 0; i < uids.length; i += CONCURRENCY) {
        await Promise.all(
          uids.slice(i, i + CONCURRENCY).map(async (uid) => {
            try {
              const { lineage, order } =
                await this.linearization.lineageWithOrder(uid, null, {
                  strict: true,
                });
              if (lineage?.length) lineages.set(uid, lineage);
              if (order === "fallback") this.state.c3Fallbacks.push(uid);
            } catch (error) {
              if (!(error instanceof LineageC3Error)) throw error;
              this.state.c3Errors.push(uid);
            }
          }),
        );
      }

      after = String(page[page.length - 1].lh_object_uid);
      this.state.processed += uids.length;
      this.state.progress = Math.min(
        69,
        Math.floor((this.state.processed / Math.max(n, 1)) * 70),
      );
    }
    return lineages;
  }

  private async writeLineages(lineages: Map<Uid, Uid[]>) {
    const entries = [...lineages];
    for (let i = 0; i < entries.length; i += WRITE_BATCH) {
      const tx = this.redis.multi();
      for (const [uid, lineage] of entries.slice(i, i + WRITE_BATCH)) {
        tx.del(lineageKey(uid));
        tx.rpush(lineageKey(uid), ...lineage);
      }
      await this.exec(tx);
    }
  }

  private async writeSubtypes(subtypes: Map<Uid, Uid[]>) {
    for (const [ancestor, members] of subtypes) {
      const tmp = `${TMP_PREFIX}${ancestor}`;
      await this.redis.del(tmp);
      for (let i = 0; i < members.length; i += SADD_BATCH) {
        await this.redis.sadd(tmp, ...members.slice(i, i + SADD_BATCH));
      }
      await this.redis.rename(tmp, subtypesKey(ancestor));
    }
  }

  /** Remove lineage and subtypes keys no taxonomy fact implies. */
  private async prune(
    lineages: Map<Uid, Uid[]>,
    subtypes: Map<Uid, Uid[]>,
  ): Promise<number> {
    let removed = 0;
    for (const [pattern, keep] of [
      ["rlc:entity:*:lineage", lineages],
      ["rlc:entity:*:subtypes", subtypes],
    ] as const) {
      let cursor = "0";
      do {
        const [next, keys] = await this.redis.scan(
          cursor,
          "MATCH",
          pattern,
          "COUNT",
          1000,
        );
        cursor = next;
        const stale = keys.filter((key) => !keep.has(key.split(":")[2]));
        if (stale.length > 0) {
          await this.redis.unlink(...stale);
          removed += stale.length;
        }
      } while (cursor !== "0");
    }
    return removed;
  }

  private async exec(tx: ReturnType<Redis["multi"]>) {
    const results = await tx.exec();
    const failed = results?.find(([error]) => error);
    if (failed) throw failed[0];
  }
}
