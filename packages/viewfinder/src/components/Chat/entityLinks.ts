import { PortalUserActions } from "@relica/websocket-contracts";

/**
 * Links to graph entities in NOUS's answers.
 *
 * NOUS writes each entity it mentions as `[name](entity:UID)` (see the
 * Answering section of packages_py/nous/src/agent/prompt.py). The chat turns
 * those into links that bring the entity into the graph and select it — the
 * same load-then-select every other "go to this entity" link in Viewfinder
 * uses, because selecting alone does not put an entity in the graph.
 *
 * Kept free of react-markdown so it can be tested without an ESM transform.
 */

const ENTITY_HREF = /^entity:(\d+)$/;

/** The UID an `entity:` link points at, or null for any other link. */
export const entityUidFromHref = (href?: string | null): number | null => {
  const match = href ? ENTITY_HREF.exec(href.trim()) : null;
  if (!match) return null;
  const uid = Number(match[1]);
  return Number.isSafeInteger(uid) && uid > 0 ? uid : null;
};

/** The messages that focus the graph on an entity: load it, then select it. */
export const focusEntityMessages = (
  uid: number,
  userId: unknown,
  environmentId: unknown,
): Array<[string, Record<string, unknown>]> => [
  [
    PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY,
    { uid, userId, environmentId },
  ],
  [PortalUserActions.SELECT_ENTITY, { uid, userId, environmentId }],
];
