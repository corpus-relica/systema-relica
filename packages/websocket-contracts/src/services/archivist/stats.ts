import { z } from "zod";
import { BaseRequestSchema, BaseResponseSchema } from "../../base";
import { DeleteScopeSchema } from "./delete-scope";
import { TaxonomyRebuildStatusSchema } from "./taxonomy";
import { uidSchema } from "@relica/types";

/**
 * Dashboard stats (#1043): Archivist describes its own data for Viewfinder's
 * dashboard. Nothing runs on a timer; there are three kinds of number:
 * - counters: committed writes, counted from the change and deletion
 *   announcements (one Redis increment per announcement), kept as hourly
 *   buckets for the last 24 hours;
 * - checks: computed when asked and the stored result is older than the
 *   request's `maxAge`, else answered from the stored result. Postgres is
 *   the truth; Redis is only inspected;
 * - sweeps: slower lists, run only by `stats:run-sweep` (admins); `stats:get`
 *   answers their last run.
 *
 * `callerScope` is the caller description Portal builds from the session,
 * never a client's. Whole-graph numbers (row counts, coverage, sequences)
 * are the same for everyone; anything naming a collection, a thing or a user
 * is limited to what the caller can see: counters per visible collection
 * plus one `other` total, the last writer's name only for a write the caller
 * can see, sweep items only for things defined in the caller's collections
 * (the rest are counted in `hidden`).
 *
 * Archivist's gateway has no authentication; Portal relays these.
 */
export const StatsActions = {
  GET: "stats:get",
  RUN_SWEEP: "stats:run-sweep",
} as const;

export type StatsActionType = (typeof StatsActions)[keyof typeof StatsActions];

export const STATS_CHECKS = [
  "taxonomy-coverage",
  "row-counts",
  "uid-sequences",
  "rootless-kinds",
  "dangling-collections",
  "unrooted-relations",
  "embeddings-coverage",
  "last-rebuild",
] as const;

export type StatsCheckName = (typeof STATS_CHECKS)[number];

export const STATS_SWEEPS = [
  "rootless-kinds",
  "undefined-things",
  "name-drift",
] as const;

export type StatsSweepName = (typeof STATS_SWEEPS)[number];

/** A day; a client never needs an older result, and 0 always recomputes. */
export const MAX_CHECK_AGE_SECONDS = 86400;

export const StatsCheckRequestSchema = z.object({
  name: z.enum(STATS_CHECKS),
  maxAge: z.number().int().min(0).max(MAX_CHECK_AGE_SECONDS),
});

export const StatsGetPayloadSchema = z.object({
  checks: z.array(StatsCheckRequestSchema).max(STATS_CHECKS.length),
  sweeps: z.array(z.enum(STATS_SWEEPS)).max(STATS_SWEEPS.length).optional(),
  callerScope: DeleteScopeSchema,
});

export type StatsGetPayload = z.infer<typeof StatsGetPayloadSchema>;

/** What a client sends Portal: Portal adds the caller description. */
export const StatsGetClientPayloadSchema = StatsGetPayloadSchema.omit({
  callerScope: true,
});

export type StatsGetClientPayload = z.infer<typeof StatsGetClientPayloadSchema>;

export const StatsGetRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(StatsActions.GET),
  payload: StatsGetPayloadSchema,
});

export const StatsRunSweepPayloadSchema = z.object({
  name: z.enum(STATS_SWEEPS),
  callerScope: DeleteScopeSchema,
});

export type StatsRunSweepPayload = z.infer<typeof StatsRunSweepPayloadSchema>;

/** What a client sends Portal: Portal adds the caller description. */
export const StatsRunSweepClientPayloadSchema = StatsRunSweepPayloadSchema.omit(
  { callerScope: true },
);

export const StatsRunSweepRequestSchema = BaseRequestSchema.extend({
  service: z.literal("archivist"),
  action: z.literal(StatsActions.RUN_SWEEP),
  payload: StatsRunSweepPayloadSchema,
});

// ---------------------------------------------------------------- counters

/** Writes in one hour, per collection or in total. */
export const StatsWriteCountsSchema = z.object({
  created: z.number(),
  updated: z.number(),
  deleted: z.number(),
});

export type StatsWriteCounts = z.infer<typeof StatsWriteCountsSchema>;

export const StatsHourSchema = z.object({
  /** The hour's start, ISO 8601 UTC. */
  hour: z.string(),
  total: StatsWriteCountsSchema,
  /** The caller's visible collections that had writes this hour. Global
   *  facts (no collection) are listed with `uid: null`. */
  collections: z.array(
    StatsWriteCountsSchema.extend({
      uid: uidSchema.nullable(),
      name: z.string().nullable(),
    }),
  ),
  /** Writes in collections the caller can't see, summed. */
  other: StatsWriteCountsSchema,
  /** Entity renames (no collection). */
  renamed: z.number(),
  /** Facts announced after direct SQL (`facts:touched`). */
  resynced: z.number(),
});

export type StatsHour = z.infer<typeof StatsHourSchema>;

export const StatsCountersSchema = z.object({
  /** The last 24 hours, oldest first, the current hour last. */
  hours: z.array(StatsHourSchema),
  lastWrite: z
    .object({
      at: z.string(),
      /** Only when the write is in a collection the caller can see. */
      author: z.string().nullable(),
      collection: z
        .object({ uid: uidSchema.nullable(), name: z.string().nullable() })
        .nullable(),
    })
    .nullable(),
});

export type StatsCounters = z.infer<typeof StatsCountersSchema>;

// ---------------------------------------------------------------- checks

export const StatsStatusSchema = z.enum(["ok", "warn", "fail"]);
export type StatsStatus = z.infer<typeof StatsStatusSchema>;

const checkResult = <T extends z.ZodType>(value: T) =>
  z.union([
    z.object({
      status: StatsStatusSchema,
      value,
      /** When it was computed, ISO 8601. */
      computedAt: z.string(),
      /** How long it took. */
      ms: z.number(),
    }),
    z.object({
      status: z.literal("unavailable"),
      error: z.string(),
      computedAt: z.string(),
    }),
  ]);

/** How the last taxonomy rebuild ended, kept across restarts. */
export const StatsLastRebuildSchema = z.object({
  status: z.enum(["complete", "error"]),
  startedAt: z.string().nullable(),
  finishedAt: z.string(),
  lineageKeys: z.number().nullable(),
  subtypesKeys: z.number().nullable(),
  /** Entities with no lineage (their hierarchy has a cycle). */
  c3Errors: z.number(),
  /**
   * Entities C3 couldn't order, given the fallback lineage instead (#46).
   * A record stored before #46 has none.
   */
  c3Fallbacks: z.number().default(0),
  error: z.string().nullable(),
});

export type StatsLastRebuild = z.infer<typeof StatsLastRebuildSchema>;

export const StatsCheckValueSchemas = {
  /** Taxonomy cache keys against Postgres: every left side of a 1146/1726
   *  has a lineage key, every right side a subtypes key. Counts only. */
  "taxonomy-coverage": z.object({
    taxonomyEntities: z.number(),
    lineageKeys: z.number(),
    supertypes: z.number(),
    subtypesKeys: z.number(),
    /** A rebuild was running, so the counts may be partial. */
    rebuilding: z.boolean(),
  }),
  "row-counts": z.object({
    facts: z.number(),
    entities: z.number(),
    kinds: z.number(),
    individuals: z.number(),
    values: z.number(),
    collections: z.number(),
  }),
  /** Each sequence must be past the highest UID in its range. */
  "uid-sequences": z.object({
    fact: z.object({ last: z.number(), max: z.number() }),
    entity: z.object({ last: z.number(), max: z.number() }),
  }),
  /** Kinds that don't reach 730000 "anything" (#1049, #1070, #1073). */
  "rootless-kinds": z.object({
    supertypesWithNoSupertype: z.number(),
    chainsMissingAnything: z.number(),
    classifiedUnderButNeverDefined: z.number(),
  }),
  /** Facts whose collection is no collection. */
  "dangling-collections": z.object({
    collections: z.number(),
    facts: z.number(),
  }),
  /** Relation types used in facts that don't reach 2850 "relation". */
  "unrooted-relations": z.object({
    relations: z.number(),
    facts: z.number(),
  }),
  /** Things with a defining fact against stored embeddings (#963). */
  "embeddings-coverage": z.object({
    things: z.number(),
    embedded: z.number(),
  }),
  /** The last taxonomy rebuild; null if none finished since Redis began. */
  "last-rebuild": StatsLastRebuildSchema.nullable(),
} satisfies Record<StatsCheckName, z.ZodType>;

export const StatsChecksSchema = z.object({
  "taxonomy-coverage": checkResult(
    StatsCheckValueSchemas["taxonomy-coverage"],
  ).optional(),
  "row-counts": checkResult(StatsCheckValueSchemas["row-counts"]).optional(),
  "uid-sequences": checkResult(
    StatsCheckValueSchemas["uid-sequences"],
  ).optional(),
  "rootless-kinds": checkResult(
    StatsCheckValueSchemas["rootless-kinds"],
  ).optional(),
  "dangling-collections": checkResult(
    StatsCheckValueSchemas["dangling-collections"],
  ).optional(),
  "unrooted-relations": checkResult(
    StatsCheckValueSchemas["unrooted-relations"],
  ).optional(),
  "embeddings-coverage": checkResult(
    StatsCheckValueSchemas["embeddings-coverage"],
  ).optional(),
  "last-rebuild": checkResult(
    StatsCheckValueSchemas["last-rebuild"],
  ).optional(),
});

export type StatsChecks = z.infer<typeof StatsChecksSchema>;

// ---------------------------------------------------------------- sweeps

/** Sweep items listed at most; `total` counts all of them. */
export const MAX_SWEEP_ITEMS = 200;

export const StatsSweepItemSchema = z.object({
  uid: uidSchema,
  name: z.string().nullable(),
  /** What is wrong, in words (e.g. the differing names). */
  detail: z.string().nullable(),
});

export const StatsSweepResultSchema = z.object({
  name: z.enum(STATS_SWEEPS),
  status: StatsStatusSchema,
  ranAt: z.string(),
  ms: z.number(),
  /** Everything the sweep found, the caller's or not. */
  total: z.number(),
  /** What the caller can see, at most MAX_SWEEP_ITEMS. */
  items: z.array(StatsSweepItemSchema),
  /** Found things defined only in collections the caller can't see. */
  hidden: z.number(),
});

export type StatsSweepResult = z.infer<typeof StatsSweepResultSchema>;

export const StatsSnapshotSchema = z.object({
  counters: StatsCountersSchema,
  checks: StatsChecksSchema,
  /** The taxonomy rebuild as it is now (held in memory, never stored), so
   *  a page can follow one while it runs. */
  rebuild: TaxonomyRebuildStatusSchema,
  /** The last run of each asked sweep; null if it never ran. */
  sweeps: z.partialRecord(
    z.enum(STATS_SWEEPS),
    StatsSweepResultSchema.nullable(),
  ),
});

export type StatsSnapshot = z.infer<typeof StatsSnapshotSchema>;

export const StatsGetResponseSchema = BaseResponseSchema.extend({
  data: StatsSnapshotSchema.optional(),
});

export const StatsRunSweepResponseSchema = BaseResponseSchema.extend({
  data: StatsSweepResultSchema.optional(),
});
