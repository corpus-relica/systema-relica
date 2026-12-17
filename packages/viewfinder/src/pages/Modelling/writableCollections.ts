import type { Uid } from "@relica/types";
export interface WritableCollection {
  uid: Uid;
  name: string;
  isDefault?: boolean;
}

/**
 * The collections the Modelling forms may write to (#1102): Archivist marks
 * each listed collection `writable` by its create rule, and Portal marks the
 * caller's default. The dropdown shows only these; the server still decides.
 */
export function writableCollectionsOf(items: unknown): WritableCollection[] {
  return Array.isArray(items) ? items.filter((item) => item?.writable) : [];
}

/** The one to preselect: the caller's default, else the first. */
export function initialCollection(
  collections: WritableCollection[],
): WritableCollection | undefined {
  return collections.find((item) => item.isDefault) ?? collections[0];
}
