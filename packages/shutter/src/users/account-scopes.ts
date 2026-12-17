import type { Uid } from "@relica/types";
import type { DeleteScope } from "@relica/websocket-contracts";

/**
 * Account teardown describes itself to Archivist as an admin that sees only
 * the collection being removed, with no default of its own: the account's
 * default collection is exactly what goes away (#1061), and since #1288 each
 * collection the account owns, one at a time. Archivist applies its
 * collection-delete rules to this like any other caller.
 */
export function accountTeardownScope(collectionUid: Uid): DeleteScope {
  return {
    visibleCollections: [collectionUid],
    writableCollections: [],
    isAdmin: true,
  };
}

/**
 * The signup person mint describes itself to Archivist as the new account
 * writing into its own fresh collection (#1102): the one collection it can
 * see and write, no admin authority. Archivist applies its create rules to
 * this like any other caller.
 */
export function accountProvisioningScope(collectionUid: Uid): DeleteScope {
  return {
    visibleCollections: [collectionUid],
    writableCollections: [collectionUid],
    isAdmin: false,
  };
}
