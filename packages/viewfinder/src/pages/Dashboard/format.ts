import type {
  CutOffCounts,
  StatsCheckName,
  StatsChecks,
  StatsGetClientPayload,
  StatsHour,
  StatsSweepName,
  TaxonomyRebuildStatus,
} from "@relica/websocket-contracts";
import type { Uid } from "@relica/types";

/**
 * How stale each check may be when the dashboard asks (#1043). Cheap checks
 * are minutes fresh; the slower ones every five minutes. Archivist answers
 * from its stored result when it is younger, so many viewers cost one run.
 */
export const CHECK_MAX_AGE: Record<StatsCheckName, number> = {
  "taxonomy-coverage": 60,
  "row-counts": 60,
  "uid-sequences": 60,
  "last-rebuild": 30,
  "rootless-kinds": 300,
  "dangling-collections": 300,
  "unrooted-relations": 300,
  "embeddings-coverage": 300,
};

export const SWEEPS: { name: StatsSweepName; title: string }[] = [
  { name: "rootless-kinds", title: "Kinds cut off from “anything”" },
  { name: "undefined-things", title: "Things named but never defined" },
  { name: "name-drift", title: "Things whose facts disagree on the name" },
];

export const STATS_REQUEST: StatsGetClientPayload = {
  checks: (Object.keys(CHECK_MAX_AGE) as StatsCheckName[]).map((name) => ({
    name,
    maxAge: CHECK_MAX_AGE[name],
  })),
  sweeps: SWEEPS.map((sweep) => sweep.name),
};

/** How often the page asks while it is open. */
export const POLL_MS = 15_000;
/** How often while a taxonomy rebuild runs (one takes ~25 s on dev). */
export const REBUILD_POLL_MS = 2_000;

export const isRebuilding = (rebuild?: TaxonomyRebuildStatus | null) =>
  rebuild?.status === "running";

/** A computed check's value, by name. */
type Value<N extends StatsCheckName> = Extract<
  NonNullable<StatsChecks[N]>,
  { value: unknown }
>["value"];

export type CardStatus = "ok" | "warn" | "fail" | "unavailable";

export interface CheckCard {
  title: string;
  status: CardStatus;
  /** The one number or word to read first. */
  headline: string;
  /** What it means, in a line. */
  detail: string;
  computedAt: string | null;
  /** A job's progress, 0–100, while one runs. */
  progress?: number;
}

const n = (value: number) => value.toLocaleString("en-US");
/** "1 fact", "2 facts". */
const count = (value: number, one: string, many = `${one}s`) =>
  `${n(value)} ${value === 1 ? one : many}`;
const percent = (have: number, want: number) =>
  want === 0 ? "100%" : `${Math.floor((have / want) * 1000) / 10}%`;

const TITLES: Record<StatsCheckName, string> = {
  "taxonomy-coverage": "Taxonomy cache",
  "row-counts": "Graph size",
  "uid-sequences": "UID sequences",
  "rootless-kinds": "Kinds reaching “anything”",
  "dangling-collections": "Collections",
  "unrooted-relations": "Relation types",
  "embeddings-coverage": "Embeddings",
  "last-rebuild": "Last cache rebuild",
};

/** One card per check, in the order the page shows them. */
/** While a rebuild runs, the cache cards follow it rather than the checks,
 *  whose last results describe the caches before it. */
const PHASE: Record<string, string> = {
  computing: "Computing lineages",
  writing: "Writing the caches",
  pruning: "Removing stale keys",
};

export function checkCards(
  checks: StatsChecks,
  now: Date,
  rebuild?: TaxonomyRebuildStatus | null,
): CheckCard[] {
  return (Object.keys(TITLES) as StatsCheckName[]).map((name) => {
    const card = checkCard(name, checks, now);
    if (!rebuild || !isRebuilding(rebuild)) return card;
    if (name === "last-rebuild") {
      return {
        ...card,
        status: "warn",
        headline: "Rebuilding",
        detail:
          `${PHASE[rebuild.phase ?? ""] ?? "Running"} · ${rebuild.progress}%` +
          (rebuild.startedAt
            ? ` · started ${ago(rebuild.startedAt, now)}`
            : ""),
        progress: rebuild.progress,
      };
    }
    if (name === "taxonomy-coverage") {
      return {
        ...card,
        status: "warn",
        headline: "…",
        detail: "A rebuild is running; coverage is checked once it ends",
      };
    }
    return card;
  });
}

export function checkCard(
  name: StatsCheckName,
  checks: StatsChecks,
  now: Date,
): CheckCard {
  const title = TITLES[name];
  const result = checks[name];
  if (!result) {
    return {
      title,
      status: "unavailable",
      headline: "—",
      detail: "Not checked yet",
      computedAt: null,
    };
  }
  if (result.status === "unavailable") {
    return {
      title,
      status: "unavailable",
      headline: "?",
      detail: `Couldn't check: ${result.error}`,
      computedAt: result.computedAt,
    };
  }
  const { status, computedAt } = result;
  const value = (result as { value: unknown }).value;
  const card = (headline: string, detail: string): CheckCard => ({
    title,
    status,
    headline,
    detail,
    computedAt,
  });
  switch (name) {
    case "taxonomy-coverage": {
      const v = value as Value<typeof name>;
      if (v.rebuilding) return card("…", "A rebuild is running");
      return card(
        percent(v.lineageKeys, v.taxonomyEntities),
        `${n(v.lineageKeys)} of ${n(v.taxonomyEntities)} lineages, ` +
          `${n(v.subtypesKeys)} of ${n(v.supertypes)} subtype sets`,
      );
    }
    case "row-counts": {
      const v = value as Value<typeof name>;
      return card(
        n(v.facts),
        `facts · ${n(v.kinds)} kinds · ${n(v.individuals)} individuals · ` +
          `${n(v.values)} values · ${n(v.collections)} collections`,
      );
    }
    case "uid-sequences": {
      const v = value as Value<typeof name>;
      const behind = [
        v.fact.last < v.fact.max && "facts",
        v.entity.last < v.entity.max && "entities",
      ].filter(Boolean);
      return card(
        behind.length ? "Behind" : "Ahead",
        behind.length
          ? `The ${behind.join(" and ")} sequence would hand out UIDs already taken`
          : `facts ${v.fact.last} · entities ${v.entity.last}`,
      );
    }
    case "rootless-kinds": {
      const v = value as Value<typeof name>;
      const total =
        v.supertypesWithNoSupertype +
        v.chainsMissingAnything +
        v.classifiedUnderButNeverDefined;
      return card(
        total === 0 ? "All" : `${n(total)} cut off`,
        total === 0
          ? "Every kind reaches “anything”"
          : `${count(v.supertypesWithNoSupertype, "undefined supertype")}, ` +
              `${count(v.chainsMissingAnything, "broken chain")}, ` +
              `${count(v.classifiedUnderButNeverDefined, "undefined kind")} in use`,
      );
    }
    case "dangling-collections": {
      const v = value as Value<typeof name>;
      return card(
        v.facts === 0 ? "Sound" : count(v.facts, "fact"),
        v.facts === 0
          ? "Every fact's collection exists"
          : `in ${count(v.collections, "collection")} that don't exist`,
      );
    }
    case "unrooted-relations": {
      const v = value as Value<typeof name>;
      return card(
        v.relations === 0 ? "All rooted" : `${n(v.relations)} unrooted`,
        v.relations === 0
          ? "Every relation type in use reaches “relation”"
          : `used by ${count(v.facts, "fact")}; ` +
              `${v.relations === 1 ? "it doesn't" : "they don't"} reach “relation” (2850)`,
      );
    }
    case "embeddings-coverage": {
      const v = value as Value<typeof name>;
      return card(
        percent(v.embedded, v.things),
        `${n(v.embedded)} of ${n(v.things)} things can be found by meaning`,
      );
    }
    case "last-rebuild": {
      const v = value as Value<typeof name>;
      if (!v) return card("Unknown", "No rebuild recorded since Redis began");
      return card(
        v.status === "error" ? "Failed" : ago(v.finishedAt, now),
        v.status === "error"
          ? v.error ?? "The rebuild failed"
          : `${n(v.lineageKeys ?? 0)} lineages` +
              (v.c3Errors
                ? ` · ${n(v.c3Errors)} with no lineage (a cycle)`
                : "") +
              (v.c3Fallbacks
                ? ` · ${n(v.c3Fallbacks)} ordered without C3`
                : ""),
      );
    }
  }
}

/** "12 s ago", "4 min ago", "3 h ago", "2 d ago". */
export function ago(iso: string, now: Date): string {
  const seconds = Math.max(
    0,
    Math.round((now.getTime() - Date.parse(iso)) / 1000),
  );
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}

export type WriteSeries = "created" | "updated" | "deleted";

/** A counter's 24 hourly values, oldest first. */
export const series = (hours: StatsHour[], kind: WriteSeries) =>
  hours.map((hour) => hour.total[kind]);

/** Bars for 24 values in a w×h box: one rect per hour, scaled to the max. */
export function bars(
  values: number[],
  width: number,
  height: number,
): { x: number; y: number; w: number; h: number }[] {
  const max = Math.max(1, ...values);
  const step = width / Math.max(1, values.length);
  return values.map((value, i) => {
    const h = value === 0 ? 0 : Math.max(1, (value / max) * height);
    return { x: i * step, y: height - h, w: Math.max(1, step - 1), h };
  });
}

/** Each visible collection's writes over the day, busiest first. */
export function collectionTotals(hours: StatsHour[]) {
  const rows = new Map<
    string,
    {
      uid: Uid | null;
      name: string | null;
      created: number;
      updated: number;
      deleted: number;
    }
  >();
  const other = { created: 0, updated: 0, deleted: 0 };
  for (const hour of hours) {
    for (const row of hour.collections) {
      const key = String(row.uid);
      const sum = rows.get(key) ?? {
        uid: row.uid,
        name: row.name,
        created: 0,
        updated: 0,
        deleted: 0,
      };
      sum.created += row.created;
      sum.updated += row.updated;
      sum.deleted += row.deleted;
      rows.set(key, sum);
    }
    other.created += hour.other.created;
    other.updated += hour.other.updated;
    other.deleted += hour.other.deleted;
  }
  const busy = (row: { created: number; updated: number; deleted: number }) =>
    row.created + row.updated + row.deleted;
  return {
    rows: [...rows.values()].sort((a, b) => busy(b) - busy(a)),
    other,
    renamed: hours.reduce((sum, hour) => sum + hour.renamed, 0),
    resynced: hours.reduce((sum, hour) => sum + hour.resynced, 0),
  };
}

/**
 * "2 kinds, 1 value and 1 individual", for what hangs below a cut-off break
 * (#1397); things the viewer can't see are only counted.
 */
export function cutOffCounts(counts: CutOffCounts, hidden = 0): string {
  const parts = [
    counts.kinds && count(counts.kinds, "kind"),
    counts.values && count(counts.values, "value"),
    counts.individuals && count(counts.individuals, "individual"),
  ].filter(Boolean) as string[];
  const seen =
    parts.length > 1
      ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
      : parts[0] ?? "";
  const unseen = hidden ? `${n(hidden)} you can't see` : "";
  if (seen && unseen) return `${seen}, and ${unseen}`;
  return seen || unseen || "nothing";
}

/** The dashboard asks for the cut-off list by itself only when the
 *  rootless-kinds card says something is cut off. */
export const cutOffSuspected = (checks: StatsChecks) => {
  const status = checks["rootless-kinds"]?.status;
  return status === "fail" || status === "warn";
};
