import { Injectable, Logger } from "@nestjs/common";
import { Redis } from "ioredis";
import { InjectRedis } from "@nestjs-modules/ioredis";
import {
  MAX_SWEEP_ITEMS,
  type DeleteScope,
  type StatsStatus,
  type StatsSweepName,
  type StatsSweepResult,
} from "@relica/websocket-contracts";

import { GraphServicePg } from "../graph/graph.service.pg";
import {
  nameDriftSweepQuery,
  rootlessKindsSweepQuery,
  sweepItemsContextQuery,
  undefinedThingsSweepQuery,
} from "./checks.sql";
import { Uid } from "@relica/types";

const SWEEP_PREFIX = "rlc:stats:sweep:";
/** A sweep is a few seconds at most; a slower one is cut off. */
const SWEEP_SETTINGS = { statement_timeout: "30s" };

export const sweepKey = (name: StatsSweepName) => SWEEP_PREFIX + name;

/** A sweep item as stored: with the collections of the facts naming it. */
interface StoredItem {
  uid: Uid;
  name: string | null;
  detail: string | null;
  /** 0 for global facts. */
  collections: Uid[];
}

interface StoredSweep extends Omit<StatsSweepResult, "items" | "hidden"> {
  items: StoredItem[];
}

const SWEEPS: Record<
  StatsSweepName,
  { query: string; status: (total: number) => StatsStatus }
> = {
  // #1073: nothing may be cut off from "anything".
  "rootless-kinds": {
    query: rootlessKindsSweepQuery,
    status: (total) => (total > 0 ? "fail" : "ok"),
  },
  "undefined-things": {
    query: undefinedThingsSweepQuery,
    status: (total) => (total > 0 ? "warn" : "ok"),
  },
  "name-drift": {
    query: nameDriftSweepQuery,
    status: (total) => (total > 0 ? "warn" : "ok"),
  },
};

/**
 * The dashboard's sweeps (#1043): lists of things, run only on request
 * (`stats:run-sweep`, admins) and kept in Redis (`rlc:stats:sweep:<name>`)
 * until the next run. A sweep finds everything; reading it limits the list
 * to things a fact the caller can see names (a visible collection or a
 * global fact), and counts the rest as `hidden` (#898: nothing about them
 * is shown).
 */
@Injectable()
export class StatsSweepsService {
  private readonly logger = new Logger(StatsSweepsService.name);
  private readonly running = new Map<StatsSweepName, Promise<void>>();
  /** The clock; tests replace it. */
  now: () => Date = () => new Date();

  constructor(
    @InjectRedis() private readonly redis: Redis,
    private readonly graphService: GraphServicePg,
  ) {}

  /** Runs the sweep (or joins the run going) and answers it for the caller. */
  async run(
    name: StatsSweepName,
    scope: DeleteScope,
  ): Promise<StatsSweepResult> {
    let run = this.running.get(name);
    if (!run) {
      run = this.sweep(name).finally(() => this.running.delete(name));
      this.running.set(name, run);
    }
    await run;
    return (await this.read([name], scope))[name]!;
  }

  /** The last run of each sweep for the caller; null if it never ran. */
  async read(
    names: StatsSweepName[],
    scope: DeleteScope,
  ): Promise<Partial<Record<StatsSweepName, StatsSweepResult | null>>> {
    const visible = new Set(scope.visibleCollections.map(Number));
    const sees = (item: StoredItem) =>
      item.collections.some((uid) => uid === "0" || visible.has(uid));
    const answers = await Promise.all(
      names.map(async (name) => {
        const raw = await this.redis.get(sweepKey(name));
        if (!raw) return [name, null] as const;
        const stored = JSON.parse(raw) as StoredSweep;
        const shown = stored.items.filter(sees);
        return [
          name,
          {
            ...stored,
            items: shown
              .slice(0, MAX_SWEEP_ITEMS)
              .map(({ uid, name: itemName, detail }) => ({
                uid,
                name: itemName,
                detail,
              })),
            hidden: stored.total - shown.length,
          },
        ] as const;
      }),
    );
    return Object.fromEntries(answers);
  }

  private async sweep(name: StatsSweepName): Promise<void> {
    const started = Date.now();
    const found: { uid: string; detail: string | null }[] =
      await this.graphService.execQuery(SWEEPS[name].query, [], SWEEP_SETTINGS);
    const uids = found.map((row) => Number(row.uid));
    const context: {
      uid: string;
      name: string | null;
      collections: string[];
    }[] = uids.length
      ? await this.graphService.execQuery(
          sweepItemsContextQuery,
          [uids],
          SWEEP_SETTINGS,
        )
      : [];
    const byUid = new Map(context.map((row) => [row.uid, row]));
    const items: StoredItem[] = found.map((row) => {
      const uid = row.uid;
      const about = byUid.get(uid);
      return {
        uid,
        name: about?.name ?? null,
        detail: row.detail ?? null,
        collections: (about?.collections ?? []).map(Number),
      };
    });
    const result: StoredSweep = {
      name,
      status: SWEEPS[name].status(items.length),
      ranAt: this.now().toISOString(),
      ms: Date.now() - started,
      total: items.length,
      items,
    };
    await this.redis.set(sweepKey(name), JSON.stringify(result));
    this.logger.log(`Sweep ${name}: ${items.length} found in ${result.ms} ms`);
  }
}
