import { randomUUID } from 'crypto';
import type { DraftEntity, DraftFact } from '@relica/types';
import type { DraftModelSession as IDraftModelSession } from '../types/session-model.types';

/**
 * MVP implementation of the DraftModelSession interface.
 *
 * A mutable in-memory subgraph for a single modelling session. Owns temp UID
 * allocation, draft entities, draft facts, and frame-based provenance.
 *
 * This is a plain class (not NestJS injectable) — instantiated per-session
 * by ModellingRuntime (#552).
 *
 * @see WRITE_PATH_SEMANTICS.md for behavioural semantics
 */
export class DraftModelSession implements IDraftModelSession {
  readonly sessionId: string;

  private _uidCounter = 0;
  private _entities = new Map<number, DraftEntity>();
  private _facts = new Map<string, DraftFact>();

  constructor(sessionId?: string) {
    this.sessionId = sessionId ?? randomUUID();
  }

  // ---------------------------------------------------------------------------
  // UID allocation
  // ---------------------------------------------------------------------------

  /**
   * Allocate a new session-scoped temp UID.
   *
   * Uses negative integers (-1, -2, -3, ...) so draft UIDs are trivially
   * distinguishable from KG UIDs (always positive). The authoritative
   * contract-level discriminator remains EntityRef.isDraft.
   */
  allocateUid(): number {
    return --this._uidCounter;
  }

  // ---------------------------------------------------------------------------
  // Entity management
  // ---------------------------------------------------------------------------

  get draftEntities(): DraftEntity[] {
    return Array.from(this._entities.values());
  }

  addEntity(entity: DraftEntity): void {
    this._entities.set(entity.uid, entity);
  }

  // ---------------------------------------------------------------------------
  // Fact management
  // ---------------------------------------------------------------------------

  get draftFacts(): DraftFact[] {
    return Array.from(this._facts.values());
  }

  /**
   * Add draft facts, upserting by draftId.
   *
   * If a fact with the same draftId already exists it is replaced. This
   * handles re-emitting createPatterns when a step is revisited.
   */
  addFacts(facts: DraftFact[]): void {
    for (const fact of facts) {
      this._facts.set(fact.draftId, fact);
    }
  }

  /**
   * Read all draft facts where lh_object_uid or rh_object_uid matches.
   */
  getFactsBySubject(uid: number): DraftFact[] {
    const results: DraftFact[] = [];
    for (const fact of this._facts.values()) {
      if (fact.lh_object_uid === uid || fact.rh_object_uid === uid) {
        results.push(fact);
      }
    }
    return results;
  }

  // ---------------------------------------------------------------------------
  // Frame invalidation
  // ---------------------------------------------------------------------------

  /**
   * Remove all draft entities and facts created by the given frame.
   *
   * Cascading invalidation (where child A's entity is referenced by child B)
   * is handled at the runtime level (#552), not here. This method performs
   * direct filtering on createdByFrameId only.
   */
  invalidateFrame(frameId: string): void {
    for (const [uid, entity] of this._entities) {
      if (entity.createdByFrameId === frameId) {
        this._entities.delete(uid);
      }
    }
    for (const [draftId, fact] of this._facts) {
      if (fact.createdByFrameId === frameId) {
        this._facts.delete(draftId);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Session lifecycle
  // ---------------------------------------------------------------------------

  /**
   * Reset the entire session — clear all drafts and reset UID counter.
   */
  reset(): void {
    this._entities.clear();
    this._facts.clear();
    this._uidCounter = 0;
  }
}
