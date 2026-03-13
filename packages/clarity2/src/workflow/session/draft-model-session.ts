import { randomUUID } from 'crypto';
import type { DraftEntity, DraftFact, ValidationIssue } from '@relica/types';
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
   * Remove draft entities and facts created by the given frames.
   *
   * Preservation is selective: if some draft entity from the targeted frames
   * is still referenced elsewhere in the live frame stack, or by a fact
   * outside the targeted frames, the connected draft component needed to keep
   * that entity valid is retained while unrelated sibling output is removed.
   */
  invalidateFrames(
    frameIds: string[],
    preservedDraftUids: Set<number> = new Set(),
  ): Set<number> {
    const frameIdSet = new Set(frameIds);
    const removedEntityUids = new Set<number>();
    const targetedEntityUids = new Set<number>();
    const targetFacts: DraftFact[] = [];
    const keepEntityUids = new Set<number>();

    for (const entity of this._entities.values()) {
      if (frameIdSet.has(entity.createdByFrameId)) {
        targetedEntityUids.add(entity.uid);
      }
    }

    for (const fact of this._facts.values()) {
      if (frameIdSet.has(fact.createdByFrameId)) {
        targetFacts.push(fact);
      }
    }

    for (const uid of preservedDraftUids) {
      if (targetedEntityUids.has(uid)) {
        keepEntityUids.add(uid);
      }
    }

    for (const fact of this._facts.values()) {
      if (frameIdSet.has(fact.createdByFrameId)) {
        continue;
      }
      if (targetedEntityUids.has(fact.lh_object_uid)) {
        keepEntityUids.add(fact.lh_object_uid);
      }
      if (targetedEntityUids.has(fact.rh_object_uid)) {
        keepEntityUids.add(fact.rh_object_uid);
      }
    }

    let changed = true;
    while (changed) {
      changed = false;
      for (const fact of targetFacts) {
        const lhsKept = keepEntityUids.has(fact.lh_object_uid);
        const rhsKept = keepEntityUids.has(fact.rh_object_uid);
        if (!lhsKept && !rhsKept) {
          continue;
        }
        if (targetedEntityUids.has(fact.lh_object_uid) && !lhsKept) {
          keepEntityUids.add(fact.lh_object_uid);
          changed = true;
        }
        if (targetedEntityUids.has(fact.rh_object_uid) && !rhsKept) {
          keepEntityUids.add(fact.rh_object_uid);
          changed = true;
        }
      }
    }

    for (const [uid, entity] of this._entities) {
      if (frameIdSet.has(entity.createdByFrameId) && !keepEntityUids.has(uid)) {
        removedEntityUids.add(uid);
        this._entities.delete(uid);
      }
    }

    for (const [draftId, fact] of this._facts) {
      if (!frameIdSet.has(fact.createdByFrameId)) {
        continue;
      }
      const preserveFact =
        keepEntityUids.has(fact.lh_object_uid) ||
        keepEntityUids.has(fact.rh_object_uid);
      if (!preserveFact) {
        this._facts.delete(draftId);
      }
    }

    return removedEntityUids;
  }

  // ---------------------------------------------------------------------------
  // Step invalidation
  // ---------------------------------------------------------------------------

  /**
   * Remove draft facts whose draftId starts with `frameId:stepId:` for
   * each given stepId, and remove any draft entities referenced only by
   * those facts.
   */
  invalidateSteps(
    frameId: string,
    stepIds: string[],
    preservedDraftUids: Set<number> = new Set(),
  ): void {
    const prefixes = stepIds.map((sid) => `${frameId}:${sid}:`);
    const removedEntityUids = new Set<number>();

    // Remove matching facts and track entity UIDs they reference
    for (const [draftId, fact] of this._facts) {
      if (prefixes.some((p) => draftId.startsWith(p))) {
        removedEntityUids.add(fact.lh_object_uid);
        removedEntityUids.add(fact.rh_object_uid);
        this._facts.delete(draftId);
      }
    }

    // Only remove entities that are no longer referenced by any remaining fact
    for (const uid of removedEntityUids) {
      if (uid >= 0) continue; // only draft UIDs (negative)
      if (preservedDraftUids.has(uid)) continue;
      const stillReferenced = Array.from(this._facts.values()).some(
        (f) => f.lh_object_uid === uid || f.rh_object_uid === uid,
      );
      if (!stillReferenced) {
        this._entities.delete(uid);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Validation
  // ---------------------------------------------------------------------------

  /**
   * Validate the draft subgraph for structural integrity.
   *
   * Checks:
   *   - At least one draft fact exists (non-empty session)
   *   - All negative UIDs in facts reference known draft entities
   *   - No self-referencing facts (lh_object_uid === rh_object_uid)
   *
   * Collection assignment is NOT checked here — it is injected at the
   * handler level during persist and validated there.
   */
  validate(): ValidationIssue[] {
    const issues: ValidationIssue[] = [];

    if (this._facts.size === 0) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_SESSION',
        message: 'Session has no draft facts to persist',
      });
      return issues;
    }

    for (const fact of this._facts.values()) {
      if (fact.lh_object_uid < 0 && !this._entities.has(fact.lh_object_uid)) {
        issues.push({
          severity: 'error',
          code: 'ORPHANED_ENTITY_REF',
          message: `Draft fact "${fact.draftId}" references unknown draft entity ${fact.lh_object_uid} (lh)`,
        });
      }
      if (fact.rh_object_uid < 0 && !this._entities.has(fact.rh_object_uid)) {
        issues.push({
          severity: 'error',
          code: 'ORPHANED_ENTITY_REF',
          message: `Draft fact "${fact.draftId}" references unknown draft entity ${fact.rh_object_uid} (rh)`,
        });
      }
      if (fact.lh_object_uid === fact.rh_object_uid) {
        issues.push({
          severity: 'error',
          code: 'SELF_REFERENCING_FACT',
          message: `Draft fact "${fact.draftId}" has lh === rh (${fact.lh_object_uid})`,
        });
      }
    }

    return issues;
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
