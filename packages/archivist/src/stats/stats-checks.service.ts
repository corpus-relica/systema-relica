import { Injectable, Logger } from "@nestjs/common";
import { Redis } from "ioredis";
import { InjectRedis } from "@nestjs-modules/ioredis";
import type {
  StatsCheckName,
  StatsChecks,
  StatsStatus,
} from "@relica/websocket-contracts";

import { GraphServicePg } from "../graph/graph.service.pg";
import { CacheService } from "../cache/cache.service";
import { TaxonomyRebuildService } from "../cache/taxonomy-rebuild.service";
import { countEmbeddableThingsQuery } from "../graph/queries.pg";
import { conesOf, NUMBER_KINDS, TEMPORAL_KINDS } from "../search/never-fuzzy";
import {
  danglingCollectionsQuery,
  embeddedCountQuery,
  rootlessKindsCountsQuery,
  rowCountsQuery,
  taxonomyEntitiesQuery,
  uidSequencesQuery,
  unrootedRelationsQuery,
} from "./checks.sql";

const CHECK_PREFIX = "rlc:stats:check:";
/** Results are kept a day at most; a client never asks for older ones. */
const RESULT_TTL_SECONDS = 86400;

type Result = NonNullable<StatsChecks[StatsCheckName]>;
type Computed = { status: StatsStatus; value: unknown };

export const checkKey = (name: StatsCheckName) => CHECK_PREFIX + name;

/** Equal is ok; a little short warns; more than 1% short fails. */
const coverage = (have: number, want: number): StatsStatus =>
  have === want ? "ok" : have < want * 0.99 ? "fail" : "warn";

/**
 * The dashboard's checks (#1043), computed only when asked: a check whose
 * stored result (`rlc:stats:check:<name>`) is younger than the request's
 * `maxAge` is answered from it, else it runs again. Postgres is the truth;
 * Redis is only inspected (the taxonomy coverage counts its keys). Viewers
 * asking at the same time share one run. A check that fails to run answers
 * `unavailable` with the reason, never throws. Nothing here runs on a timer.
 */
@Injectable()
export class StatsChecksService {
  private readonly logger = new Logger(StatsChecksService.name);
  private readonly running = new Map<StatsCheckName, Promise<Result>>();
  /** The clock; tests replace it. */
  now: () => Date = () => new Date();

  private readonly checks: Record<StatsCheckName, () => Promise<Computed>> = {
    "taxonomy-coverage": () => this.taxonomyCoverage(),
    "row-counts": () => this.rowCounts(),
    "uid-sequences": () => this.uidSequences(),
    "rootless-kinds": () => this.rootlessKinds(),
    "dangling-collections": () => this.danglingCollections(),
    "unrooted-relations": () => this.unrootedRelations(),
    "embeddings-coverage": () => this.embeddingsCoverage(),
    "last-rebuild": () => this.lastRebuild(),
  };

  constructor(
    @InjectRedis() private readonly redis: Redis,
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly rebuild: TaxonomyRebuildService,
  ) {}

  /** Each asked check, from its stored result or run again. */
  async get(
    requests: { name: StatsCheckName; maxAge: number }[],
  ): Promise<StatsChecks> {
    const answers = await Promise.all(
      requests.map(async ({ name, maxAge }) => {
        const stored = await this.stored(name);
        // maxAge 0 always runs again, and so does a cache check stored
        // before a rebuild that has started or finished since.
        const fresh =
          maxAge > 0 &&
          stored &&
          this.now().getTime() - Date.parse(stored.computedAt) <=
            maxAge * 1000 &&
          !this.rebuiltSince(name, stored.computedAt);
        return [name, fresh ? stored : await this.run(name)] as const;
      }),
    );
    return Object.fromEntries(answers) as StatsChecks;
  }

  /** Checks a taxonomy rebuild changes the answer to. */
  private static readonly REBUILT: StatsCheckName[] = [
    "taxonomy-coverage",
    "last-rebuild",
  ];

  private rebuiltSince(name: StatsCheckName, computedAt: string): boolean {
    if (!StatsChecksService.REBUILT.includes(name)) return false;
    const rebuild = this.rebuild.status();
    if (rebuild.status === "running") return true;
    return (
      !!rebuild.finishedAt &&
      Date.parse(rebuild.finishedAt) > Date.parse(computedAt)
    );
  }

  private async stored(name: StatsCheckName): Promise<Result | null> {
    try {
      const raw = await this.redis.get(checkKey(name));
      return raw ? (JSON.parse(raw) as Result) : null;
    } catch {
      return null;
    }
  }

  /** Runs the check, or joins the run already going. */
  private run(name: StatsCheckName): Promise<Result> {
    const going = this.running.get(name);
    if (going) return going;
    const run = this.compute(name).finally(() => this.running.delete(name));
    this.running.set(name, run);
    return run;
  }

  private async compute(name: StatsCheckName): Promise<Result> {
    const started = Date.now();
    let result: Result;
    try {
      const { status, value } = await this.checks[name]();
      result = {
        status,
        value,
        computedAt: this.now().toISOString(),
        ms: Date.now() - started,
      } as Result;
      this.logger.debug(
        `Check ${name}: ${status} in ${Date.now() - started} ms`,
      );
    } catch (error) {
      result = {
        status: "unavailable",
        error: error instanceof Error ? error.message : String(error),
        computedAt: this.now().toISOString(),
      };
      this.logger.warn(`Check ${name} couldn't run: ${result.error}`);
    }
    try {
      await this.redis.set(
        checkKey(name),
        JSON.stringify(result),
        "EX",
        RESULT_TTL_SECONDS,
      );
    } catch (error) {
      this.logger.warn(`Couldn't keep check ${name}: ${error}`);
    }
    return result;
  }

  private async one<T>(sql: string, params: unknown[] = []): Promise<T> {
    const [row] = await this.graphService.execQuery(sql, params);
    return row as T;
  }

  /** Keys matching a pattern, counted with SCAN (never KEYS). */
  private async countKeys(pattern: string): Promise<number> {
    let cursor = "0";
    let count = 0;
    do {
      const [next, keys] = await this.redis.scan(
        cursor,
        "MATCH",
        pattern,
        "COUNT",
        1000,
      );
      cursor = next;
      count += keys.length;
    } while (cursor !== "0");
    return count;
  }

  private async taxonomyCoverage(): Promise<Computed> {
    const rebuilding = this.rebuild.status().status === "running";
    const [{ lh, rh }, lineageKeys, subtypesKeys] = await Promise.all([
      this.one<{ lh: number; rh: number }>(taxonomyEntitiesQuery),
      this.countKeys("rlc:entity:*:lineage"),
      this.countKeys("rlc:entity:*:subtypes"),
    ]);
    const worst = [coverage(lineageKeys, lh), coverage(subtypesKeys, rh)];
    return {
      status: rebuilding
        ? "warn"
        : worst.includes("fail")
          ? "fail"
          : worst.includes("warn")
            ? "warn"
            : "ok",
      value: {
        taxonomyEntities: lh,
        lineageKeys,
        supertypes: rh,
        subtypesKeys,
        rebuilding,
      },
    };
  }

  private async rowCounts(): Promise<Computed> {
    return { status: "ok", value: await this.one(rowCountsQuery) };
  }

  private async uidSequences(): Promise<Computed> {
    const row = await this.one<Record<string, string>>(uidSequencesQuery);
    const fact = { last: Number(row.fact_last), max: Number(row.fact_max) };
    const entity = {
      last: Number(row.entity_last),
      max: Number(row.entity_max),
    };
    return {
      // A sequence behind its table hands out UIDs already taken (#926).
      status: fact.last < fact.max || entity.last < entity.max ? "fail" : "ok",
      value: { fact, entity },
    };
  }

  private async rootlessKinds(): Promise<Computed> {
    const row = await this.one<Record<string, number>>(
      rootlessKindsCountsQuery,
    );
    const value = {
      supertypesWithNoSupertype: row.no_supertype,
      chainsMissingAnything: row.chain_misses,
      classifiedUnderButNeverDefined: row.never_defined,
    };
    // #1073: nothing may be cut off from "anything".
    return {
      status: Object.values(value).some((n) => n > 0) ? "fail" : "ok",
      value,
    };
  }

  private async danglingCollections(): Promise<Computed> {
    const value = await this.one<{ collections: number; facts: number }>(
      danglingCollectionsQuery,
    );
    return { status: value.facts > 0 ? "fail" : "ok", value };
  }

  private async unrootedRelations(): Promise<Computed> {
    const value = await this.one<{ relations: number; facts: number }>(
      unrootedRelationsQuery,
    );
    return { status: value.relations > 0 ? "warn" : "ok", value };
  }

  private async embeddingsCoverage(): Promise<Computed> {
    const [temporal, numbers] = await Promise.all([
      conesOf(this.cacheService, TEMPORAL_KINDS),
      conesOf(this.cacheService, NUMBER_KINDS),
    ]);
    const [{ total }, { embedded }] = await Promise.all([
      this.one<{ total: number }>(countEmbeddableThingsQuery, [
        null,
        null,
        temporal,
        numbers,
      ]),
      this.one<{ embedded: number }>(embeddedCountQuery),
    ]);
    return {
      // Some things have no name to embed, so a little short only warns.
      status:
        embedded >= total ? "ok" : embedded >= total * 0.9 ? "warn" : "fail",
      value: { things: total, embedded },
    };
  }

  private async lastRebuild(): Promise<Computed> {
    const value = await this.rebuild.lastRebuild();
    return {
      status: !value
        ? "warn"
        : value.status === "error"
          ? "fail"
          : value.c3Errors > 0
            ? "warn"
            : "ok",
      value,
    };
  }
}
