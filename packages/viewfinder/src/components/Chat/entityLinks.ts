import { isUid, type Uid } from "@relica/types";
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
 * A UID is text (#33): digits, or a `#` number such as `#34E-1`. The link
 * carries it encoded, `entity:%2334E-1`, as a URL path does; a raw `#` is
 * read too.
 *
 * Kept free of react-markdown so it can be tested without an ESM transform.
 */

const ENTITY_HREF = /^entity:(\S+)$/;

/** The UID an `entity:` link points at, or null for any other link. */
export const entityUidFromHref = (href?: string | null): Uid | null => {
  const match = href ? ENTITY_HREF.exec(href.trim()) : null;
  if (!match) return null;
  let text: string;
  try {
    text = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return isUid(text) ? text : null;
};

/** The messages that focus the graph on an entity: load it, then select it. */
export const focusEntityMessages = (
  uid: Uid,
  userId: unknown,
  environmentId: unknown,
): Array<[string, Record<string, unknown>]> => [
  [
    PortalUserActions.LOAD_SPECIALIZATION_HIERARCHY,
    { uid, userId, environmentId },
  ],
  [PortalUserActions.SELECT_ENTITY, { uid, userId, environmentId }],
];
