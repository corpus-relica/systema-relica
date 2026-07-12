import { Injectable, Logger } from '@nestjs/common';
import { GraphServicePg } from '../graph/graph.service.pg';
import { CacheService } from '../cache/cache.service';
import { LinearizationService } from '../linearization/linearization.service';
import { UIDService } from '../uid/uid.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { Fact } from '@relica/types';

/**
 * PostgreSQL implementation of KindService
 * Manages type hierarchy operations (specialization/generalization relationships)
 */
@Injectable()
export class KindService {
  private readonly logger = new Logger(KindService.name);

  constructor(
    private readonly graphService: GraphServicePg,
    private readonly linService: LinearizationService,
    private readonly cacheService: CacheService,
    private readonly uidService: UIDService,
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  async addSupertype(
    uid: number,
    name: string,
    newSupertypeUid: number,
    partialDefinition: string,
    fullDefinition: string,
  ) {
    // Get the supertype information
    const supertypeFacts =
      await this.gellishBaseService._getSpecializationFactInternal(newSupertypeUid);

    if (!supertypeFacts || supertypeFacts.length === 0) {
      this.logger.warn(
        `No specialization fact found for supertype UID: ${newSupertypeUid}`,
      );
      return [];
    }

    const supertype = supertypeFacts[0];

    // Create new fact object
    const [factUid] = await this.uidService.reserveFactUID(1);
    const fact: Fact = {
      fact_uid: factUid,
      lh_object_uid: parseInt('' + uid),
      lh_object_name: name,
      rh_object_uid: parseInt('' + newSupertypeUid),
      rh_object_name: supertype.lh_object_name,
      rel_type_uid: 1146,
      rel_type_name: 'is a specialization of',
      partial_definition: partialDefinition,
      full_definition: fullDefinition,
      latest_update: new Date().toISOString().split('T')[0],
    };

    // Insert fact into PostgreSQL
    const insertQuery = `
      INSERT INTO facts (
        fact_uid, lh_object_uid, lh_object_name,
        rh_object_uid, rh_object_name, rel_type_uid,
        rel_type_name, partial_definition, full_definition,
        latest_update
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *
    `;

    const params = [
      fact.fact_uid,
      fact.lh_object_uid,
      fact.lh_object_name,
      fact.rh_object_uid,
      fact.rh_object_name,
      fact.rel_type_uid,
      fact.rel_type_name,
      fact.partial_definition,
      fact.full_definition,
      fact.latest_update,
    ];

    try {
      const result = await this.graphService.execWriteQuery(
        insertQuery,
        params,
      );

      if (result && result.length > 0) {
        // Update caches
        await this.cacheService.appendFact(fact);
        return result;
      }

      return [];
    } catch (error) {
      this.logger.error(`Error adding supertype: ${error.message}`);
      throw error;
    }
  }

  async removeSupertype(uid: number, supertypeUid: number) {
    // Get the specialization facts for this entity
    const specializationFacts =
      await this.gellishBaseService._getSpecializationFactInternal(uid);
    const supertype = specializationFacts.find(
      (s: Fact) => s.rh_object_uid === supertypeUid,
    );

    if (!supertype) {
      this.logger.warn(
        `No supertype found for uid: ${uid}, supertypeUid: ${supertypeUid}`,
      );
      return [];
    }

    this.logger.debug('Removing supertype: ', supertype);
    this.logger.debug(`uid: ${uid}, supertypeUid: ${supertypeUid}`);

    // Delete the specialization fact from PostgreSQL
    const deleteQuery = `
      DELETE FROM facts
      WHERE lh_object_uid = $1
        AND rh_object_uid = $2
        AND rel_type_uid = 1146
      RETURNING *
    `;

    try {
      const result = await this.graphService.execWriteQuery(deleteQuery, [
        uid,
        supertypeUid,
      ]);

      if (!result || result.length === 0) {
        return [];
      }

      // Update caches - recalculate lineage
      const lineage = await this.linService.calculateLineage(uid);
      const descendants = await this.cacheService.allDescendantsOf(uid);

      if (lineage.length === 0) {
        // Clear the lineage of this entity and all descendants
        await this.cacheService.clearEntityLineageCache(uid);
        await Promise.all(
          descendants.map(async (descendant) => {
            await this.cacheService.clearEntityLineageCache(descendant);
          }),
        );
      } else {
        // Recalculate the lineage of this entity and all descendants
        await this.cacheService.addToEntityLineageCache(uid, lineage);
        await Promise.all(
          descendants.map(async (descendant) => {
            const descendantLineage =
              await this.linService.calculateLineage(descendant);
            await this.cacheService.addToEntityLineageCache(
              descendant,
              descendantLineage,
            );
          }),
        );
      }

      // Remove descendant UIDs from each ancestor on lineage
      await this.cacheService.removeEntityFromLineageDescendants(
        uid,
        supertypeUid,
      );

      // Remove from facts cache of involved entities
      await this.cacheService.removeFromFactsInvolvingEntity(
        supertype.lh_object_uid,
        supertype.fact_uid,
      );
      await this.cacheService.removeFromFactsInvolvingEntity(
        supertype.rh_object_uid,
        supertype.fact_uid,
      );

      return result;
    } catch (error) {
      this.logger.error(`Error removing supertype: ${error.message}`);
      throw error;
    }
  }

  async addParentToKind(
    uid: number,
    name: string,
    newParentUID: number,
    partialDefinition: string,
    fullDefinition: string,
  ) {
    // This is just a wrapper for addSupertype
    return await this.addSupertype(
      uid,
      name,
      newParentUID,
      partialDefinition,
      fullDefinition,
    );
  }

  async reparentKind(
    uid: number,
    name: string,
    newParentUID: number,
    partialDefinition: string,
    fullDefinition: string,
  ) {
    // Get current specialization fact
    const specFacts =
      await this.gellishBaseService._getSpecializationFactInternal(uid);

    if (!specFacts || specFacts.length === 0) {
      this.logger.warn(`No specialization fact found for UID: ${uid}`);
      // If no current parent, just add the new one
      return await this.addSupertype(
        uid,
        name,
        newParentUID,
        partialDefinition,
        fullDefinition,
      );
    }

    const currentSpecFact = specFacts[0];

    // Remove current supertype
    await this.removeSupertype(uid, currentSpecFact.rh_object_uid);

    // Add new supertype
    return await this.addSupertype(
      uid,
      name,
      newParentUID,
      partialDefinition,
      fullDefinition,
    );
  }
}
