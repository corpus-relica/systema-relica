/**
 * Who may change a fact from the FactPanel. This MIRRORS Archivist's update
 * rule (#1051: the delete rule on the fact's stored collection) only to hide
 * controls that would be refused; Archivist still decides. Change the rule
 * in Archivist (`fact/update-access.ts`) and here together.
 */
export interface FactWriter {
  isAdmin: boolean;
  defaultCollectionId: number | null;
  ownedCollectionIds: number[];
}

/**
 * A fact in the caller's default or a collection they own can be changed by
 * them; a global fact (no collection) only by an admin, who may change any
 * fact they can see.
 */
export function canWriteFact(
  fact: { collection_uid?: unknown },
  caller: FactWriter,
): boolean {
  if (caller.isAdmin) return true;
  const collection = Number(fact.collection_uid ?? 0);
  if (!collection) return false;
  return (
    (caller.defaultCollectionId !== null &&
      collection === Number(caller.defaultCollectionId)) ||
    caller.ownedCollectionIds.map(Number).includes(collection)
  );
}

/**
 * Where the caller may move a fact: the collections Archivist marks writable
 * for them (never re-derived here), and "no collection" (global) for admins
 * only.
 */
export function moveTargets<C extends { writable?: boolean }>(
  collections: C[],
  caller: Pick<FactWriter, "isAdmin">,
): { collections: C[]; allowGlobal: boolean } {
  return {
    collections: collections.filter((collection) => collection.writable),
    allowGlobal: caller.isAdmin,
  };
}
