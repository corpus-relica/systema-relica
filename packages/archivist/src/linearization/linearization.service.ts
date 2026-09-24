import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { GraphServicePg } from '../graph/graph.service.pg';
import { GellishBaseService } from '../gellish-base/gellish-base.service';

import {
  specializationHierarchyInline,
  allFactsInvolvingEntity,
  allRelatedFactsQueryc,
  subtypesCone,
  supertypesQuery,
} from '../graph/queries.pg';

import { linearize } from 'c3-linearization';

/** The entity's specialization hierarchy has no C3 linearization (#1047). */
export class LineageC3Error extends Error {
  constructor(
    readonly uid: number,
    reason: string,
  ) {
    super(`No C3 lineage for entity ${uid}: ${reason}`);
    this.name = 'LineageC3Error';
  }
}

export interface LineageOptions {
  /**
   * Throw on a failed hierarchy query instead of treating it as "no lineage".
   * Cache maintenance needs this: an empty result deletes the cached lineage.
   */
  strict?: boolean;
}

@Injectable()
export class LinearizationService {
  private readonly logger = new Logger(LinearizationService.name);

  constructor(
    private readonly graphService: GraphServicePg,
    @Inject(forwardRef(() => GellishBaseService))
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  /**
   * Calculate specialization hierarchy using PostgreSQL
   * Returns facts that form the specialization path from an entity to 730000
   */
  async calculateSpecializationHierarchy(
    uid: number,
    visibleCollections: number[] | null = null,
    { strict = false }: LineageOptions = {},
  ) {
    try {
      const result = await this.graphService.execQuery(
        specializationHierarchyInline,
        [uid, [1146, 1726], visibleCollections], // PostgreSQL uses positional params
      );

      // Return the facts directly - no path object processing needed
      return result;
    } catch (error) {
      if (strict) throw error;
      console.error('Error fetching specialization hierarchy:', error);
      return [];
    }
  }

  /**
   * Calculate lineage using C3 linearization algorithm
   * Much simpler without Neo4j path processing
   */
  async calculateLineage(
    uid: number,
    visibleCollections: number[] | null = null,
    options: LineageOptions = {},
  ) {
    if (visibleCollections !== null && visibleCollections.length === 0)
      return [];

    const result = await this.calculateSpecializationHierarchy(
      uid,
      visibleCollections,
      options,
    );

    if (result.length === 0) {
      return [];
    }

    const factsSet = new Set();
    const facts: any[] = [];

    // Process facts directly - no path segments
    result.forEach((record) => {
      const factData = record.get ? record.get('r').properties : record;
      const factUID = factData.fact_uid;

      if (!factsSet.has(factUID)) {
        factsSet.add(factUID);
        facts.push(factData);
      }
    });

    // Build graph for C3 linearization
    const graph = facts.reduce((acc, fact) => {
      const lh_uid = fact.lh_object_uid;
      const rh_uid = fact.rh_object_uid;
      if (!acc[lh_uid]) acc[lh_uid] = [];
      acc[lh_uid].push(rh_uid);
      return acc;
    }, {});

    let lineage;
    try {
      lineage = linearize(graph);
    } catch (error) {
      throw new LineageC3Error(uid, error.message);
    }

    // Ensure all UIDs are integers
    Object.keys(lineage).forEach((key) => {
      lineage[key] = lineage[key].map((uid) =>
        typeof uid === 'number' ? uid : parseInt(uid),
      );
    });

    return lineage[uid];
  }

  /**
   * Core Sample finds the most relevant facts about an entity by looking at its inheritance chain.
   * Same logic but simpler implementation without Neo4j specifics
   */
  async getCoreSampleAgnostic(
    uid: number,
    relTypeUid: number,
    dir: 'lh_object_uid' | 'rh_object_uid' = 'lh_object_uid',
  ): Promise<any[]> {
    try {
      this.logger.debug(
        `Getting core sample for UID ${uid} with relation type ${relTypeUid}`,
      );

      // Step 1: Get specialization hierarchy
      const specH =
        await this.gellishBaseService._getSpecializationHierarchyInternal(uid);

      // Step 2: Reverse facts to get subject-centric order
      const specFacts = [...specH.facts].reverse();

      // Step 3: Process each level in the hierarchy and collect results
      const results: any[] = [];

      for (const item of specFacts) {
        const hierarchyUid = item[dir];

        // Step 4: Get related facts for this hierarchy UID
        const facts = await this.getRelatedFactsByRelationType(
          hierarchyUid,
          relTypeUid,
        );

        // Add facts to result vector (flattened)
        results.push(...facts);
      }

      this.logger.debug(
        `Core sample for UID ${uid}: found ${results.length} total facts`,
      );
      return results;
    } catch (error) {
      this.logger.error(`Error getting core sample for UID ${uid}:`, error);
      return [];
    }
  }

  /**
   * Get core sample for left-hand objects
   */
  async getCoreSample(uid: number, relTypeUid: number): Promise<any[]> {
    this.logger.debug(
      `Getting core sample for UID ${uid} with relation type ${relTypeUid}`,
    );
    return await this.getCoreSampleAgnostic(uid, relTypeUid, 'lh_object_uid');
  }

  /**
   * Get core sample for right-hand objects
   */
  async getCoreSampleRH(uid: number, relTypeUid: number): Promise<any[][]> {
    this.logger.debug(
      `Getting core sample for UID ${uid} with relation type ${relTypeUid}`,
    );
    return this.getCoreSampleAgnostic(uid, relTypeUid, 'rh_object_uid');
  }

  /**
   * Get related entities on UID subtype cone
   */
  async getRelatedOnUidSubtypeCone(
    uid: number,
    relTypeUid: number,
  ): Promise<any[]> {
    try {
      this.logger.debug(
        `Getting related on subtype cone for UID ${uid} with relation type ${relTypeUid}`,
      );

      // Get the subtype cone (all subtypes of the given UID)
      const subtypeCone = await this.getSubtypesCone(uid);

      // Include the original UID in the search
      const allUids = [uid, ...(subtypeCone || [])];

      // For each UID in the cone, find related facts
      const allRelatedFacts: any[] = [];

      for (const currentUid of allUids) {
        try {
          const facts = await this.retrieveAllFacts(currentUid);

          // Filter for facts with the specified relation type
          const relatedFacts = facts.filter(
            (fact: any) => fact.rel_type_uid === relTypeUid,
          );

          allRelatedFacts.push(...relatedFacts);
        } catch (error) {
          this.logger.warn(
            `Could not get facts for UID ${currentUid} in subtype cone:`,
            error,
          );
        }
      }

      // Remove duplicates based on fact_uid
      const uniqueFacts = allRelatedFacts.filter(
        (fact, index, array) =>
          array.findIndex((f) => f.fact_uid === fact.fact_uid) === index,
      );

      this.logger.debug(
        `Found ${uniqueFacts.length} related facts on subtype cone for UID ${uid}`,
      );
      return uniqueFacts;
    } catch (error) {
      this.logger.error(
        `Error getting related on subtype cone for UID ${uid}:`,
        error,
      );
      return [];
    }
  }

  /**
   * Get inherited relation - walks up specialization hierarchy to find inherited relationships
   */
  async getInheritedRelation(
    uid: number,
    relTypeUid: number,
  ): Promise<any | null> {
    try {
      this.logger.debug(
        `Getting inherited relation for UID ${uid} with relation type ${relTypeUid}`,
      );

      // Get the specialization hierarchy (supertypes)
      const supertypes = await this.getSupertypes(uid);

      // Walk up the hierarchy looking for the relation
      for (const supertypeUid of supertypes || []) {
        try {
          const facts = await this.retrieveAllFacts(supertypeUid);

          const inheritedFact = facts.find(
            (fact: any) =>
              fact.lh_object_uid === supertypeUid &&
              fact.rel_type_uid === relTypeUid,
          );

          if (inheritedFact) {
            this.logger.debug(
              `Found inherited relation from supertype ${supertypeUid} for UID ${uid}`,
            );
            return inheritedFact;
          }
        } catch (error) {
          this.logger.warn(
            `Could not get facts for supertype ${supertypeUid}:`,
            error,
          );
        }
      }

      // If not found in supertypes, check the entity itself
      try {
        const facts = await this.retrieveAllFacts(uid);
        const directFact = facts.find(
          (fact: any) =>
            fact.lh_object_uid === uid && fact.rel_type_uid === relTypeUid,
        );

        if (directFact) {
          this.logger.debug(
            `Found direct relation (not inherited) for UID ${uid}`,
          );
          return directFact;
        }
      } catch (error) {
        this.logger.warn(`Could not get facts for UID ${uid}:`, error);
      }

      this.logger.debug(
        `No inherited relation found for UID ${uid} with relation type ${relTypeUid}`,
      );
      return null;
    } catch (error) {
      this.logger.error(
        `Error getting inherited relation for UID ${uid}:`,
        error,
      );
      return null;
    }
  }

  /**
   * Helper method to retrieve all facts for a given UID
   * Much simpler without Neo4j node processing
   */
  private async retrieveAllFacts(uid: number): Promise<any[]> {
    try {
      const result = await this.graphService.execQuery(
        allFactsInvolvingEntity,
        [uid], // PostgreSQL positional param
      );

      // Direct access to fact data - no Neo4j node unwrapping
      return result.map((record) => {
        if (record.get) {
          // Handle wrapped result
          const factNode = record.get('f') || record.get('r');
          return factNode.properties || factNode;
        }
        // Direct row access
        return record;
      });
    } catch (error) {
      this.logger.error(`Error retrieving facts for UID ${uid}:`, error);
      return [];
    }
  }

  /**
   * Helper method to get subtypes cone for a given UID
   * Simple PostgreSQL query
   */
  private async getSubtypesCone(uid: number): Promise<number[]> {
    try {
      const result = await this.graphService.execQuery(subtypesCone, [uid]);
      return result.map((record) => {
        if (record.get) {
          return record.get('uid');
        }
        return record.uid;
      });
    } catch (error) {
      this.logger.error(`Error getting subtypes cone for UID ${uid}:`, error);
      return [];
    }
  }

  /**
   * Helper method to get supertypes for a given UID
   * Simple PostgreSQL query
   */
  private async getSupertypes(uid: number): Promise<number[]> {
    try {
      const result = await this.graphService.execQuery(supertypesQuery, [uid]);
      return result.map((record) => {
        if (record.get) {
          return record.get('uid');
        }
        return record.uid;
      });
    } catch (error) {
      this.logger.error(`Error getting supertypes for UID ${uid}:`, error);
      return [];
    }
  }

  /**
   * Helper method to get related facts by relation type
   * Direct PostgreSQL query without Neo4j complexity
   */
  private async getRelatedFactsByRelationType(
    uid: number,
    relTypeUid: number,
  ): Promise<any[]> {
    try {
      const relatedFacts = await this.graphService.execQuery(
        allRelatedFactsQueryc,
        [uid, [relTypeUid]], // PostgreSQL positional params
      );

      // Simple result mapping - no Neo4j node conversion
      return relatedFacts.map((record) => {
        if (record.get) {
          const factNode = record.get('r') || record.get('f');
          return factNode.properties || factNode;
        }
        return record;
      });
    } catch (error) {
      this.logger.error(
        `Error getting related facts for UID ${uid} with relation type ${relTypeUid}:`,
        error,
      );
      return [];
    }
  }
}
