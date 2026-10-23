import {
  ChangedFactRow,
  CollectionUpdatedEvent,
  EntityEvents,
  EntityRenamedEvent,
  FactEvents,
  FactsResyncedEvent,
  FactUpdatedEvent,
} from "@relica/websocket-contracts";

import type { ThingChange } from "../events/thing-change-bus.service";
import { withNumericColumns } from "../graph/numeric-columns";

export type ChangeBroadcast =
  | { event: typeof FactEvents.UPDATED; payload: FactUpdatedEvent }
  | { event: typeof FactEvents.RESYNCED; payload: FactsResyncedEvent }
  | { event: typeof EntityEvents.RENAMED; payload: EntityRenamedEvent }
  | {
      event: typeof EntityEvents.COLLECTION_UPDATED;
      payload: CollectionUpdatedEvent;
    };

const asRow = (row: Record<string, any>) =>
  withNumericColumns(row) as ChangedFactRow;

/**
 * What the gateway broadcasts for a change the services announced (#1377):
 * the rewrites of existing facts, which copies of them (Aperture's
 * environments) must follow, and facts announced after direct SQL (#951).
 * New facts and a new collection reach no copy, so they aren't broadcast.
 */
export function changeBroadcastOf(change: ThingChange): ChangeBroadcast | null {
  switch (change.kind) {
    case "fact-changed":
      return {
        event: FactEvents.UPDATED,
        payload: { fact: asRow(change.after) },
      };
    case "entity-renamed":
      return {
        event: EntityEvents.RENAMED,
        payload: {
          entity_uid: change.uid,
          new_name: change.name,
          changes: change.changes,
        },
      };
    case "collection-updated":
      return {
        event: EntityEvents.COLLECTION_UPDATED,
        payload: {
          collection_uid: change.uid,
          collection_name: change.name,
          facts: change.rows.map(asRow),
        },
      };
    case "facts-resynced":
      return {
        event: FactEvents.RESYNCED,
        payload: { facts: change.rows.map(asRow), missing: change.missing },
      };
    default:
      return null;
  }
}
