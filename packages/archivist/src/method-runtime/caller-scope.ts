import type { DeleteScope } from "@relica/websocket-contracts";
import type { MethodContext } from "./method-runtime.types";

/**
 * The invoking user's scope. `delete:` and `deprecate:` steps may remove
 * only what the user could delete directly (#1045), and fact steps may write
 * only where the user could write directly (#1102): their own default
 * collection and the collections they own (#1288), or any visible
 * collection (and global) for admins; never an unseen one. A
 * `[collection=…]` override is checked the same way.
 */
export function callerScopeOf(ctx: MethodContext): DeleteScope {
  const defaultCollectionId =
    ctx.defaultCollectionId != null ? Number(ctx.defaultCollectionId) : null;
  const owned = (ctx.ownedCollections ?? [])
    .map(Number)
    .filter((uid) => ctx.visibleCollections.includes(uid));
  return {
    visibleCollections: ctx.visibleCollections,
    writableCollections: Array.from(
      new Set([
        ...(defaultCollectionId != null ? [defaultCollectionId] : []),
        ...owned,
      ]),
    ),
    defaultCollectionId,
    isAdmin: ctx.isAdmin === true,
  };
}
