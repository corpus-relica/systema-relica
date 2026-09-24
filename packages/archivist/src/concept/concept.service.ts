import { Injectable } from '@nestjs/common';
import {
  allFactsInvolvingEntity,
  deleteFactQuery,
  deleteEntityQuery,
} from '../graph/queries.pg';
import { GraphServicePg } from '../graph/graph.service.pg';
import { CacheService } from '../cache/cache.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { DeleteScope } from '@relica/websocket-contracts';
import { classifyDeleteAccess, DeleteDeniedError } from '../fact/delete-access';

@Injectable()
export class ConceptService {
  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly gellishBaseService: GellishBaseService,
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
   */
  async deleteEntity(uid, scope: DeleteScope | null) {
    if (scope !== null) await this.assertEntityDeletable(uid, scope);

    // to delete an entity we need to delete all the facts involving the entity
    // deeper still, not pictured here, if the entity is a relationship type
    // we need to delete all the eddges that are of that relationship type
    const factUIDs = await this.cacheService.allFactsInvolvingEntity(uid);
    const facts = await Promise.all(
      factUIDs.map(async (factUID) => {
        return await this.gellishBaseService._getFactInternal(factUID);
      }),
    );
    console.log('FACT UIDS', factUIDs);
    await Promise.all(
      facts.map(async (fact) => {
        console.log('FACT', fact);
        await this.cacheService.removeFromFactsInvolvingEntity(
          fact.lh_object_uid,
          fact.fact_uid,
        );
        await this.cacheService.removeFromFactsInvolvingEntity(
          fact.rh_object_uid,
          fact.fact_uid,
        );
        await this.graphService.execWriteQuery(deleteFactQuery, [
          fact.fact_uid,
        ]);
      }),
    );

    await this.cacheService.removeEntity(uid);

    // delete all the facts
    await this.graphService.execWriteQuery(deleteEntityQuery, [uid]);

    return { result: 'success', uid: uid, deletedFacts: facts };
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
