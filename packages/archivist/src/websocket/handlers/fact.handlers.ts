import { Logger, Injectable } from '@nestjs/common';
import { Socket, Server } from 'socket.io';
import { FactService } from '../../fact/fact.service';
import { GellishBaseService } from '../../gellish-base/gellish-base.service';
import { CacheService } from '../../cache/cache.service';
import {
  FactCreateMessage,
  FactQueryMessage,
} from '../types/websocket.types';
import {
  FactEvents,
  FactUidQueryMessage,
  FactMultiUidQueryMessage,
  FactEntityRelationQueryMessage,
  FactRelatedSubtypesConeQueryMessage,
  FactBatchDeleteMessage,
  FactDeleteMessage,
} from '@relica/websocket-contracts';
import { Fact } from '@relica/types';
import { requireDeleteScope } from '../../fact/delete-access';

@Injectable()
export class FactHandlers {
  private readonly logger = new Logger(FactHandlers.name);
  private server: Server;

  constructor(
    private readonly factService: FactService,
    private readonly gellishBaseService: GellishBaseService,
    private readonly cacheService: CacheService,
  ) {}

  setServer(server: Server) {
    this.server = server;
  }

  // Cache management helper method (from FactController)
  private async updateLineage(descendantUID: number) {
    const lineage = await this.cacheService.lineageOf(descendantUID);

    await Promise.all(
      lineage.map(async (ancestorUID) => {
        await this.cacheService.addDescendantTo(ancestorUID, descendantUID);
      }),
    );
  }

  async handleFactCreate(data: FactCreateMessage, client: Socket) {
    // Service returns the raw fact row directly (throws on failure)
    const result = await this.factService.submitBinaryFact(data);

    // Update the lineage cache
    await this.updateLineage(result.lh_object_uid);
    this.cacheService.clearDescendants();

    return result;
  }

  // async handleFactUpdate(data: FactUpdateMessage, client: Socket) {
  async handleFactUpdate(fact: any, client: Socket) {
    const updatedFact = await this.gellishBaseService.updateFact(fact);
    if (!updatedFact) {
      throw new Error(`Fact with UID ${fact.fact_uid} not found`);
    }

    // Broadcast fact update event to all connected clients (other services)
    if (this.server) {
      this.server.emit(FactEvents.UPDATED, {
        fact_uid: updatedFact.fact_uid,
        updatedFact,
        timestamp: Date.now(),
      });
    }
    return {
      success: true,
      updatedFact,
    };
  }

  async handleFactUpsert(data: any, client: Socket) {
    const { fact_uid, ...updates } = data;

    // Use the new upsert method that throws on missing fact
    const updatedFact = await this.factService.upsertFact(fact_uid, updates);

    // Broadcast fact update event to all connected clients (other services)
    if (this.server) {
      this.server.emit(FactEvents.UPDATED, {
        fact_uid: updatedFact.fact_uid,
        updatedFact,
        timestamp: Date.now(),
      });
    }

    return {
      success: true,
      updatedFact,
    };
  }

  async handleFactUpsertBatch(data: any, client: Socket) {
    const { updates } = data;

    // Use the batch upsert method
    const result = await this.factService.upsertFactsBatch(updates);

    // Broadcast update events for successful updates
    if (this.server && result.successful.length > 0) {
      result.successful.forEach((fact) => {
        this.server.emit(FactEvents.UPDATED, {
          fact_uid: fact.fact_uid,
          updatedFact: fact,
          timestamp: Date.now(),
        });
      });
    }

    return {
      success: true,
      successful: result.successful,
      failed: result.failed,
      summary: {
        total: updates.length,
        succeeded: result.successful.length,
        failed: result.failed.length,
      },
    };
  }

  async handleFactDelete(data: FactDeleteMessage, client: Socket) {
    console.log('HANDLE FACT DELETE');
    console.log(data);

    const deleteResult = await this.factService.deleteFact(
      data.fact_uid,
      requireDeleteScope(data),
    );

    // Broadcast fact deletion event to all connected clients (other services)
    if (this.server && deleteResult) {
      this.server.emit(FactEvents.DELETED, {
        fact_uid: data.fact_uid,
        deletedFact: { fact_uid: data.fact_uid }, // PostgreSQL returns boolean, provide minimal fact data
        timestamp: Date.now(),
      });
    }

    return { fact_uid: data.fact_uid, success: deleteResult };
  }

  async handleFactGet(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    const dbFact = await this.gellishBaseService.getFact(data.uid, vc);
    return dbFact;
  }

  async handleFactGetDefinitive(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    this.logger.log('🔍 Getting entity definitive facts');
    const vc = data.visibleCollections || [];
    const facts = await this.gellishBaseService.getDefinitiveFacts(
      data.uid,
      vc,
    );
    this.logger.log(`✅ Successfully retrieved ${facts?.length} facts`);
    return facts;
  }

  async handleFactGetDefinitiveBatch(
    data: { uids: number[]; visibleCollections?: number[] },
    client: Socket,
  ) {
    this.logger.log(
      `🔍 Getting batch definitive facts for ${data.uids?.length} UIDs`,
    );

    if (!Array.isArray(data.uids) || data.uids.length === 0) {
      throw new Error('UIDs array is required and must not be empty');
    }

    // Validate UIDs are numbers
    const validUIDs = data.uids.filter(
      (uid) => typeof uid === 'number' && !isNaN(uid),
    );
    if (validUIDs.length !== data.uids.length) {
      throw new Error('All UIDs must be valid numbers');
    }

    const vc = data.visibleCollections || [];
    const results = await this.gellishBaseService.getDefinitiveFactsBatch(
      validUIDs,
      vc,
    );
    console.log(results[0]);
    this.logger.log(
      `✅ Successfully retrieved batch facts for ${results.length} entities`,
    );
    return results;
  }

  async handleGetAllRelated(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getAllRelatedFacts(data.uid, vc);
  }

  async handleFactGetSubtypes(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSubtypes(data.uid, vc);
  }

  async handleFactGetSubtypesCone(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSubtypesCone(data.uid, vc);
  }

  async handleFactGetSupertypes(
    data: FactQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getSupertypes(data.uid, vc);
  }

  async handleFactGetClassified(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getClassified(
      data.uid,
      data.recursive || false,
      vc,
    );
  }

  async handleFactValidate(data: FactCreateMessage, client: Socket) {
    return await this.factService.validateFact(data);
  }

  // Batch operations for cache building (ported from Clojure :archivist.fact/batch-get)
  async handleFactBatchGet(data: any, client: Socket) {
    const { skip, range, relTypeUids } = data;
    const result = await this.factService.getBatchFacts(
      skip,
      range,
      relTypeUids,
    );
    return result.facts;
  }

  // Count operation for cache building (ported from Clojure :archivist.fact/count)
  async handleFactCount(data: any, client: Socket) {
    const count = await this.factService.getFactsCount();
    return { count };
  }

  // Single fact submission with validation
  async handleFactSubmitFact(data: Fact, client: Socket) {
    // Validate the fact before submission
    const validation = await this.factService.validateFact(data);
    if (!validation.valid) {
      throw new Error(`Fact validation failed: ${validation.message}`);
    }

    const result = await this.factService.submitBinaryFact(data);

    // Update the lineage cache
    await this.updateLineage(result.lh_object_uid);
    this.cacheService.clearDescendants();

    return result;
  }

  // Batch fact submission with validation
  // async handleFactSubmitBatch(data: FactSubmitBatchMessage, client: Socket) {
  async handleFactSubmitBatch(data: any, client: Socket) {
    // const { facts } = data;
    const facts = (() => {
      if (Array.isArray(data)) {
        return data;
      } else if (data.facts && Array.isArray(data.facts)) {
        return data.facts;
      } else {
        throw new Error('Invalid batch data format');
      }
    })();

    // Fill in missing names from UIDs where possible
    // This helps with validation and user feedback
    for (const fact of facts) {
      const {
        lh_object_uid,
        rel_type_uid,
        rh_object_uid,
        lh_object_name,
        rel_type_name,
        rh_object_name,
      } = fact;

      if (!lh_object_name && lh_object_uid) {
        const names = await this.gellishBaseService.getNames(lh_object_uid);
        if (names.length > 0) {
          fact.lh_object_name = names[0];
        }
      }

      if (!rel_type_name && rel_type_uid) {
        const names = await this.gellishBaseService.getNames(rel_type_uid);
        if (names.length > 0) {
          fact.rel_type_name = names[0];
        }
      }

      if (!rh_object_name && rh_object_uid) {
        const names = await this.gellishBaseService.getNames(rh_object_uid);
        if (names.length > 0) {
          fact.rh_object_name = names[0];
        }
      }
    }

    // Validate the facts before submission
    const validation = await this.factService.validateFacts(facts);
    this.logger.log(
      `🔍 Validating batch of ${facts.length} facts before submission`,
    );
    if (!validation.valid) {
      if (validation.errors) {
        this.logger.warn(
          `Batch validation failed: ${validation.errors.length} errors:\n` +
            validation.errors
              .map(
                (e) =>
                  `  [${e.index}] lh: "${e.lh_object_name}" (${e.lh_object_uid}) → rel: ${e.rel_type_uid} "${e.rel_type_name}" → rh: "${e.rh_object_name}" (${e.rh_object_uid})\n      Error: ${e.message}`,
              )
              .join('\n'),
        );
      }
      return {
        success: false,
        message: `Batch validation failed: ${validation.message}`,
        validationErrors: validation.errors ?? [],
      };
    }

    const result = await this.factService.submitBinaryFacts(facts);

    // Update the lineage cache for all facts
    await Promise.all(
      result.facts.map(async (fact) => {
        await this.updateLineage(fact.lh_object_uid);
      }),
    );
    this.cacheService.clearDescendants();

    return result;
  }

  // Export filtering methods
  async handleGetUniqueFactValues(data: any, client: Socket) {
    const { field } = data;
    const result = await this.factService.getUniqueFactValues(field);
    return result;
  }

  async handleGetExportPreview(data: any, client: Socket) {
    const { criteria } = data;
    // Extract the actual filter criteria from the nested structure
    const filterCriteria = criteria.criteria || criteria;
    const recordCount =
      await this.factService.getFilteredFactsCount(filterCriteria);
    return { recordCount };
  }

  // =====================================================
  // NEW HANDLERS (from FactController migration)
  // =====================================================

  async handleGetClassificationFact(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getClassificationFact(data.uid, vc);
  }

  async handleGetClassificationFacts(
    data: FactUidQueryMessage,
    client: Socket,
  ) {
    // getClassificationFacts uses _internal (multi-uid batch for internal resolution)
    return await this.gellishBaseService.getClassificationFacts([data.uid]);
  }

  async handleGetSpecializationHierarchy(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationHierarchy(
      data.uid,
      vc,
    );
  }

  async handleGetSH(data: FactUidQueryMessage, client: Socket) {
    // getSH is internal-only (uses _getSpecializationHierarchyInternal)
    return await this.gellishBaseService.getSH(data.uid);
  }

  async handleGetSpecializationFact(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationFact(data.uid, vc);
  }

  async handleGetSpecializationFacts(
    data: FactMultiUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSpecializationFacts(data.uids, vc);
  }

  async handleGetQualificationFact(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getQualificationFact(data.uid, vc);
  }

  async handleGetQualifications(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getQualifications(data.uid, vc);
  }

  async handleGetSynonyms(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getSynonyms(data.uid, vc);
  }

  async handleGetInverses(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.gellishBaseService.getInverses(data.uid, vc);
  }

  /**
   * Relation-names read (#832): returns a relation KIND's surface forms as a
   * stable, de-duplicated ordered list — canonical + synonyms (forward) then
   * inverse phrases — for the edge-name cycling UI.
   *
   * Sourced from `getNamesWithInverses`, which resolves the canonical name from
   * the kind's 1146/1225 definitional facts (plus 1981 synonyms and 1986 inverse
   * phrases). This is the ontological name resolver (collection-global), so the
   * list always includes the canonical form regardless of the fact's current
   * (possibly re-expressed) rel_type_name.
   */
  async handleGetRelationNames(
    data: { uid: number; visibleCollections?: number[] },
    _client: Socket,
  ) {
    const uid = Number(data.uid);
    const { allNames, inverseNames } =
      await this.gellishBaseService.getNamesWithInverses(uid);

    const seen = new Set<string>();
    const forms: { label: string; isInverse: boolean }[] = [];
    for (const label of allNames || []) {
      if (label && !seen.has(label)) {
        seen.add(label);
        forms.push({ label, isInverse: inverseNames.has(label) });
      }
    }

    return { forms };
  }

  async handleGetFactsAboutKind(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactsAboutKind(data.uid, vc);
  }

  async handleGetFactsAboutIndividual(
    data: FactUidQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactsAboutIndividual(data.uid, vc);
  }

  async handleGetFactsAboutRelation(data: FactUidQueryMessage, client: Socket) {
    // getFactsAboutRelation only calls getRequiredRole which uses _internal
    return await this.factService.getFactsAboutRelation(data.uid);
  }

  // #841: resolve a relation kind's effective required role-1/role-2 (inherited
  // up the 1146 hierarchy). Unscoped — required roles are ontological invariants
  // on relation kinds, not user-collection data.
  async handleGetRequiredRoles(data: FactUidQueryMessage, client: Socket) {
    return await this.gellishBaseService.getRequiredRoles(data.uid);
  }

  // #948: fact instances of a relation kind (exact or subtype cone),
  // collection-scoped and paginated.
  async handleGetFactInstances(
    data: FactUidQueryMessage & {
      includeCone?: boolean;
      page?: number;
      pageSize?: number;
      visibleCollections?: number[];
    },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactInstancesOfRelation(data.uid, vc, {
      includeCone: data.includeCone,
      page: data.page,
      pageSize: data.pageSize,
    });
  }

  async handleGetFactsRelatingEntities(
    data: FactEntityRelationQueryMessage & { visibleCollections?: number[] },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getFactsRelatingEntities(
      data.uid1,
      data.uid2,
      vc,
    );
  }

  async handleDeleteBatch(data: FactBatchDeleteMessage, client: Socket) {
    this.logger.log(`🗑️ Deleting batch of ${data.uids.length} facts`);
    const result = await this.factService.deleteFacts(
      data.uids,
      requireDeleteScope(data),
    );

    // Broadcast batch deletion event to all connected clients
    if (this.server) {
      this.server.emit(FactEvents.DELETED, {
        fact_uids: data.uids,
        deleteResult: result,
        timestamp: Date.now(),
      });
    }

    this.logger.log(`✅ Successfully deleted ${data.uids.length} facts`);
    return result;
  }

  async handleGetRelatedSubtypesCone(
    data: FactRelatedSubtypesConeQueryMessage & {
      visibleCollections?: number[];
    },
    client: Socket,
  ) {
    const vc = data.visibleCollections || [];
    return await this.factService.getRelatedOnUIDSubtypeCone(
      data.lh_object_uid,
      data.rel_type_uid,
      vc,
    );
  }

  async handleRelateByTriple(payload: any, client: Socket) {
    const { lh_object_uid, rel_type_uid, rh_object_uid, ...additionalFields } =
      payload;

    const fact = await this.factService.relateByTriple(
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      additionalFields,
    );

    return { success: true, fact };
  }

  async handleUnrelateByTriple(payload: any, client: Socket) {
    const { lh_object_uid, rel_type_uid, rh_object_uid } = payload;

    const result = await this.factService.unrelateByTriple(
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      requireDeleteScope(payload),
    );

    return result;
  }
}
