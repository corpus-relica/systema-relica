import { Injectable, Logger } from "@nestjs/common";

import { deferToCommit } from "../graph/transaction-scope";
import type { FactRow } from "../embedding/affected-things";

/** One committed change to the facts, as the write paths announce it. */
export type ThingChange =
  /** Facts written (submit, relate, method fact steps). */
  | { kind: "facts-created"; rows: FactRow[] }
  /** One fact edited in place (fact:update, fact:upsert). */
  | { kind: "fact-changed"; before: FactRow; after: FactRow }
  /** An entity renamed: every fact naming it was rewritten. */
  | { kind: "entity-renamed"; uid: number }
  /** A thing's own facts rewritten some other way (collection update). */
  | { kind: "thing-changed"; uid: number };

type Listener = (change: ThingChange) => void;

/**
 * Creations and edits of facts (#964), the counterpart of DeletionEventBus,
 * which announces deletions. The services that write facts announce each
 * committed change here, after COMMIT, next to their taxonomy `reconcile`;
 * the embeddings refresh listens, so a new derived store subscribes once
 * instead of instrumenting every write path (#951).
 *
 * - Inside a transaction scope the change waits for the COMMIT (#1054) and is
 *   dropped on a rollback, so a dry run or a failed invoke announces nothing.
 * - Nothing is announced when nothing was written.
 * - Announcing never throws: the write has already happened.
 *
 * A write path that changes facts without announcing here (or on
 * DeletionEventBus) leaves embeddings stale until the next backfill.
 */
@Injectable()
export class ThingChangeBus {
  private readonly logger = new Logger(ThingChangeBus.name);
  private readonly listeners = new Set<Listener>();

  factsCreated(rows: FactRow[]): void {
    const written = (rows ?? []).filter(Boolean);
    if (written.length === 0) return;
    this.announce({ kind: "facts-created", rows: written });
  }

  factChanged(before: FactRow | null, after: FactRow | null): void {
    if (!before || !after) return;
    this.announce({ kind: "fact-changed", before, after });
  }

  entityRenamed(uid: number): void {
    this.announce({ kind: "entity-renamed", uid: Number(uid) });
  }

  thingChanged(uid: number): void {
    this.announce({ kind: "thing-changed", uid: Number(uid) });
  }

  onChange(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Inside a transaction scope, waits for the COMMIT; dropped on a rollback. */
  private announce(change: ThingChange): void {
    const emit = () => {
      for (const listener of this.listeners) {
        try {
          listener(change);
        } catch (error) {
          this.logger.error("Thing change listener failed", error);
        }
      }
    };
    if (!deferToCommit(emit)) emit();
  }
}
