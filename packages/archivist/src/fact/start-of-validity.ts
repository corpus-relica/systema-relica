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
  fact: { rel_type_uid?: number | string | null; effective_from?: unknown },
  now: string,
): string | null {
  const stated = fact.effective_from;
  if (typeof stated === "string" && stated.trim() !== "") return stated;
  return (STARTS_WHEN_WRITTEN as readonly number[]).includes(
    Number(fact.rel_type_uid),
  )
    ? now
    : null;
}
