import type { CacheService } from "../cache/cache.service";
import { Uid } from "@relica/types";

/**
 * What name search never fuzzy-matches (#959), shared with the embeddings
 * backfill (#963), which embeds none of it: keep the two in step, or vector
 * search (#965) offers what trigram search hides.
 */

/** The 1980 "alias for a term" family: synonyms, abbreviations, codes, symbols … */
export const NAME_FAMILY_UID = "1980";

/**
 * Kinds whose values are numbers: number, numeric array (the ordered pairs)
 * and representation of time (Relica's "time in milliseconds", whose UID
 * differs per environment). Their values are matched by exact name only.
 */
export const NUMBER_KINDS = ["910132", "2034", "4690"];

/**
 * Temporal kinds: dates (550571 date, 553136 day in time), points (550023)
 * and periods (2064). Their individuals are machine-named and never matched.
 */
export const TEMPORAL_KINDS = ["550571", "553136", "550023", "2064"];

/**
 * Date UIDs: a date's UID is the date itself (YYYYMMDD, #1125), and Archivist
 * treats 15,000,000–29,999,999 as dates. Never matched.
 */
export const DATE_UIDS = { first: 15000000, last: 29999999 } as const;

/** A kind and every kind under it (`allDescendantsOf` leaves the kind out). */
export async function coneOf(
  cacheService: CacheService,
  kindUid: Uid,
): Promise<Uid[]> {
  const descendants = await cacheService.allDescendantsOf(kindUid);
  return [kindUid, ...descendants.filter((uid) => uid !== kindUid)];
}

/** The union of several kinds' cones. */
export async function conesOf(
  cacheService: CacheService,
  kindUids: Uid[],
): Promise<Uid[]> {
  const cones = await Promise.all(
    kindUids.map((uid) => coneOf(cacheService, uid)),
  );
  return [...new Set(cones.flat())];
}
