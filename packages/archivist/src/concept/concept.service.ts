import { Injectable } from '@nestjs/common';
import { deleteFactQuery, deleteEntityQuery } from '../graph/queries.pg';
import { GraphServicePg } from '../graph/graph.service.pg';
import { CacheService } from '../cache/cache.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';

@Injectable()
export class ConceptService {
  constructor(
    private readonly graphService: GraphServicePg,
    private readonly cacheService: CacheService,
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  async deleteEntity(uid) {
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
}
