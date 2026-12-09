import { Uid } from "@relica/types";
/**
 * A new fact's start of validity, `effective_from` (Gellish column 9, "when
 * the fact became valid", Formal English §16.23), #1451.
 *
 * - A start the writer states is kept.
 * - A new specialization (1146) or qualification (1726) is a concept being
 *   "invented, created or proposed for the first time", so it starts now.
 * - Any other new fact (an individual's classification, an aspect, a
 *   relation between things …) became true at some moment nobody told us,
 *   so it gets no start (null), never the clock. When Relica recorded it is
 *   `created_at` (column 22).
 *
 * Exactly 1146 and 1726: the relations the taxonomy caches read
 * (`TAXONOMY_REL_TYPES`, cache/cache.service.ts); their subtypes get no start.
 */
export const STARTS_WHEN_WRITTEN = [1146, 1726] as const;

export function startOfValidity(
  fact: { rel_type_uid?: Uid | null; effective_from?: unknown },
  now: string,
): string | null {
  // A stated start counts only when it is a date (#1453): the column is a
  // timestamptz, which would refuse free text.
  const stated = statedTimestamp(fact.effective_from);
  if (stated) return stated;
  return (STARTS_WHEN_WRITTEN as readonly number[]).includes(fact.rel_type_uid)
    ? now
    : null;
}

/**
 * A stated date for one of the two fact date columns (`effective_from`,
 * `latest_update`, both `timestamptz` since migration 036, #1453), as ISO
 * text in UTC, or null when the value isn't a date.
 *
 * - A valid `Date` is taken as it is.
 * - Text must be an ISO date (`YYYY-MM-DD`) or date-time, with or without
 *   an offset (`Z`, `+hh`, `+hhmm`, `+hh:mm`); no offset means UTC, so the
 *   answer doesn't depend on the process's time zone. The day is checked
 *   against its month before any `Date` is made, since `new Date` rolls an
 *   impossible day over (2023-02-31 becomes 3 March), as the loader's
 *   `dateOrBlank` does (#1452).
 * - Anything else (free text, '', a number, null) is null.
 */
const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i;

export function statedTimestamp(value: unknown): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value !== "string") return null;
  const m = value.trim().match(ISO_DATE);
  if (!m) return null;
  const [, y, mo, d, hh, mi, ss, frac, offset] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysIn = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1) return null;
  if (day > daysIn[month - 1]) return null;
  if (hh === undefined) return `${y}-${mo}-${d}T00:00:00.000Z`;
  if (Number(hh) > 23 || Number(mi) > 59 || Number(ss ?? 0) > 59) {
    return null;
  }
  const ms = (frac ?? "").slice(0, 3).padEnd(3, "0");
  let zone = "Z";
  if (offset && offset.toUpperCase() !== "Z") {
    const digits = offset.slice(1).replace(":", "");
    zone = `${offset[0]}${digits.slice(0, 2)}:${digits.slice(2, 4) || "00"}`;
  }
  const time = Date.parse(
    `${y}-${mo}-${d}T${hh}:${mi}:${ss ?? "00"}.${ms}${zone}`,
  );
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}
