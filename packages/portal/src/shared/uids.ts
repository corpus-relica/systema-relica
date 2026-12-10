import { isUid, type Uid } from "@relica/types";

/**
 * UIDs are text end to end (#32): what isn't UID text is dropped, never
 * converted. A scope that held numbers would match nothing in Archivist,
 * which compares text, so every write would be denied and every read empty.
 */
export function uidsOf(values?: readonly unknown[] | null): Uid[] {
  return Array.from(new Set((values ?? []).filter(isUid)));
}

/** One UID, or null when the value isn't UID text (#32). */
export function uidOrNull(value: unknown): Uid | null {
  return isUid(value) ? value : null;
}
