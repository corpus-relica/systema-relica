/** Collections nobody may delete or edit (#1061). */
export const SYSTEM_COLLECTIONS = [1049, 970178];

/** A listed collection's marks: Portal's from the session (#1288), Archivist's (#1312). */
export interface MarkedCollection {
  uid: number | string;
  isOwned?: boolean;
  isPublic?: boolean;
}

export interface CollectionCaller {
  isAdmin: boolean;
  defaultCollectionId?: number | string | null;
}

const isCallerDefault = (
  collection: MarkedCollection,
  caller: CollectionCaller,
) =>
  caller.defaultCollectionId != null &&
  Number(collection.uid) === Number(caller.defaultCollectionId);

/**
 * Mirrors Archivist's drop rule (`mayDropOrEmpty`, #1061, #1288), which still
 * decides: never a system collection, never your own default; any other if
 * admin; a collection you own if it isn't public (others may rely on it,
 * #1312).
 */
export function canDeleteCollection(
  collection: MarkedCollection,
  caller: CollectionCaller,
): boolean {
  if (SYSTEM_COLLECTIONS.includes(Number(collection.uid))) return false;
  if (isCallerDefault(collection, caller)) return false;
  if (caller.isAdmin) return true;
  return collection.isOwned === true && collection.isPublic !== true;
}

/**
 * Mirrors Archivist's collection-update rules (#1072, #1288), which still
 * decide: never a system collection; your own default or a collection you
 * own, or any visible one if admin.
 */
export function canEditCollection(
  collection: MarkedCollection,
  caller: CollectionCaller,
): boolean {
  return (
    !SYSTEM_COLLECTIONS.includes(Number(collection.uid)) &&
    (caller.isAdmin ||
      collection.isOwned === true ||
      isCallerDefault(collection, caller))
  );
}
