import { Injectable, Logger } from "@nestjs/common";

import { deferToCommit } from "../graph/transaction-scope";
import type { FactRow } from "../embedding/affected-things";

/** One fact a rename rewrote: which of its name columns got the new name. */
export interface RenamedFact {
  fact_uid: number;
  set: Record<string, string>;
}

/** One committed change to the facts, as the write paths announce it. */
export type ThingChange =
  /** Facts written (submit, relate, method fact steps). */
  | { kind: "facts-created"; rows: FactRow[] }
  /** One fact edited in place (fact:update, fact:upsert). */
  | { kind: "fact-changed"; before: FactRow; after: FactRow }
  /**
   * An entity renamed: every fact naming it was rewritten. `changes` lists
   * each fact and the name columns that now hold `name` (#1377), so a copy of
   * the facts (Aperture's environments) is patched by Archivist's own rule.
   */
  | {
      kind: "entity-renamed";
      uid: number;
      name: string;
      changes: RenamedFact[];
    }
  /**
   * A collection renamed or redescribed (#1377): `rows` are its own
   * classification facts as rewritten, and every fact in it now carries
   * `collection_name` = `name`.
   */
  | { kind: "collection-updated"; uid: number; name: string; rows: FactRow[] }
  /** A thing's own facts rewritten some other way (a new collection). */
  | { kind: "thing-changed"; uid: number }
  /**
   * Facts changed by direct SQL and named afterwards with `facts:touched`
   * (#951): `rows` as they now read, `missing` the fact UIDs that no longer
   * exist. What they were before is not known.
   */
  | { kind: "facts-resynced"; rows: FactRow[]; missing: number[] };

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

  entityRenamed(uid: number, name: string, changes: RenamedFact[]): void {
    this.announce({
      kind: "entity-renamed",
      uid: Number(uid),
      name,
      changes: (changes ?? []).map(({ fact_uid, set }) => ({
        fact_uid: Number(fact_uid),
        set,
      })),
    });
  }

  collectionUpdated(uid: number, name: string, rows: FactRow[]): void {
    this.announce({
      kind: "collection-updated",
      uid: Number(uid),
      name,
      rows: (rows ?? []).filter(Boolean),
    });
  }

  thingChanged(uid: number): void {
    this.announce({ kind: "thing-changed", uid: Number(uid) });
  }

  factsResynced(rows: FactRow[], missing: number[]): void {
    const read = (rows ?? []).filter(Boolean);
    const gone = (missing ?? []).map(Number);
    if (read.length === 0 && gone.length === 0) return;
    this.announce({ kind: "facts-resynced", rows: read, missing: gone });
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
