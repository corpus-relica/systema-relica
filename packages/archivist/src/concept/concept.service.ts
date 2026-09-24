import { Injectable, Optional } from '@nestjs/common';
import {
  allFactsInvolvingEntity,
  deleteEntityQuery,
} from '../graph/queries.pg';
import { GraphServicePg } from '../graph/graph.service.pg';
import { CacheService, taxonomyLhUids } from '../cache/cache.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { DeleteScope } from '@relica/websocket-contracts';
import { classifyDeleteAccess, DeleteDeniedError } from '../fact/delete-access';
import { DeletionEventBus } from '../events/deletion-event-bus.service';

@Injectable()
export class ConceptService {
  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly gellishBaseService: GellishBaseService,
    // Optional so specs that build the service without it keep working;
    // CoreModule always provides it.
    @Optional() private readonly deletionEvents?: DeletionEventBus,
  ) {}

  /**
   * Refuse, before anything is deleted, unless the caller may delete every
   * fact the entity delete would remove (#1045). The enumeration is
   * deliberately unscoped (1146 facts and hidden collections included) and
   * never leaves this service; any unseen or unwritable fact gets the one
   * generic denial (#898).
   */
  private async assertEntityDeletable(uid: number, scope: DeleteScope) {
    const facts = await this.graphService.execQuery(allFactsInvolvingEntity, [
      uid,
      null,
    ]);
    const denied = facts.some(
      (fact) => classifyDeleteAccess(fact.collection_uid, scope) !== 'allowed',
    );
    if (denied) throw new DeleteDeniedError();
  }

  /**
   * Delete an entity and every fact it takes part in. `scope` is the caller's
   * delete authority; `null` only for internal callers not acting for a user.
   * The facts come from Postgres in one statement, which is atomic (#1044).
   * Its subtypes lose it as a parent, so they are reconciled with it (#1047).
   * The deletion is announced as the entity's, facts included (#1050); its
   * facts get no fact-deletion event of their own.
   */
  async deleteEntity(uid, scope: DeleteScope | null) {
    if (scope !== null) await this.assertEntityDeletable(uid, scope);

    const deletedFacts = await this.graphService.execWriteQuery(
      deleteEntityQuery,
      [uid],
    );
    await this.cacheService.reconcile([uid, ...taxonomyLhUids(deletedFacts)]);
    this.deletionEvents?.entitiesDeleted([uid], deletedFacts);

    return { result: 'success', uid: uid, deletedFacts };
  }

  /**
   * Delete several entities. Every entity is checked before any is deleted,
   * so one denial leaves the whole batch untouched. Each delete re-checks, so
   * a fact added between the two passes still can't slip through.
   */
  async deleteEntities(uids: number[], scope: DeleteScope | null) {
    if (scope !== null) {
      for (const uid of uids) await this.assertEntityDeletable(uid, scope);
    }
    return Promise.all(uids.map((uid) => this.deleteEntity(uid, scope)));
  }
}
