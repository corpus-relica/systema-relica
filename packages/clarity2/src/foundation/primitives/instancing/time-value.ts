/**
 * A point in time's value is a number on the time-in-milliseconds scale
 * (point > 5025 > value); the time is the value's NAME, never its UID
 * (#1226: the point reader read the UID, so every point showed as 1970).
 *
 * Names on dev are integer milliseconds ("1753378200000"), a few in
 * scientific notation from the seed sheets ("1.75572E+12", rounded there),
 * and two ISO dates ("2025-08-20T20:08:03.520Z"). Anything else is null.
 */
export function msOfTimeValueName(name: unknown): number | null {
  if (typeof name !== "string" || name.trim() === "") return null;
  const asNumber = Number(name);
  if (Number.isFinite(asNumber)) return asNumber;
  const asDate = Date.parse(name);
  return Number.isFinite(asDate) ? asDate : null;
}
