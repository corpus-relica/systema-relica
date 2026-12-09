import { Injectable, Logger } from "@nestjs/common";
import type {
  DeletedFactRow,
  EntitiesDeletedEvent,
  FactsDeletedEvent,
} from "@relica/websocket-contracts";

import { deferToCommit } from "../graph/transaction-scope";
import { Uid } from "@relica/types";

type Listener<T> = (event: T) => void;

/**
 * Deletion events (#1050). The services that delete facts announce each
 * committed deletion here, after COMMIT; the gateway forwards them to the
 * sockets (Aperture evicts the facts from environments). Emitting from the
 * services rather than the WS handlers covers every caller: methods, unrelate,
 * collection teardown, admin tools.
 *
 * - Inside a transaction scope the event waits for the COMMIT (#1054: a
 *   method invoke commits once, at its end) and is dropped on a rollback,
 *   so a dry run or a failed invoke announces nothing.
 * - Nothing is emitted when nothing was deleted.
 * - Emitting never throws: the delete has already happened, and a listener
 *   error must not report it as failed.
 */
@Injectable()
export class DeletionEventBus {
  private readonly logger = new Logger(DeletionEventBus.name);
  private readonly factListeners = new Set<Listener<FactsDeletedEvent>>();
  private readonly entityListeners = new Set<Listener<EntitiesDeletedEvent>>();

  /** Facts deleted on their own (deleteFact, collection teardown). */
  factsDeleted(rows: any[]): void {
    const deletedFacts = normalize(rows);
    if (deletedFacts.length === 0) return;
    this.whenCommitted(() =>
      this.notify(this.factListeners, {
        fact_uids: deletedFacts.map((row) => row.fact_uid),
        deletedFacts,
      }),
    );
  }

  /** Entities deleted, with every fact that touched them. */
  entitiesDeleted(uids: Uid[], rows: any[]): void {
    const deletedFacts = normalize(rows);
    if (deletedFacts.length === 0) return;
    this.whenCommitted(() =>
      this.notify(this.entityListeners, {
        uids: [...uids],
        deletedFacts,
      }),
    );
  }

  onFactsDeleted(listener: Listener<FactsDeletedEvent>): () => void {
    this.factListeners.add(listener);
    return () => this.factListeners.delete(listener);
  }

  onEntitiesDeleted(listener: Listener<EntitiesDeletedEvent>): () => void {
    this.entityListeners.add(listener);
    return () => this.entityListeners.delete(listener);
  }

  private whenCommitted(emit: () => void) {
    if (!deferToCommit(emit)) emit();
  }

  private notify<T>(listeners: Set<Listener<T>>, event: T) {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch (error) {
        this.logger.error("Deletion event listener failed", error);
      }
    }
  }
}

/** Rows as Postgres returned them: their UIDs are text, as the contract says (#30). */
function normalize(rows: any[]): DeletedFactRow[] {
  return (rows ?? [])
    .filter((row) => row?.fact_uid != null)
    .map((row) => ({ ...row }));
}
