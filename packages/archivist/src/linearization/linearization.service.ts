import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { GraphServicePg } from '../graph/graph.service.pg';
import { GellishBaseService } from '../gellish-base/gellish-base.service';

import {
  specializationHierarchyInline,
  allRelatedFactsQueryc,
} from '../graph/queries.pg';

import { linearize } from 'c3-linearization';
import { orderParents } from './parent-order';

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

    const facts = result.map((record) =>
      record.get ? record.get('r').properties : record,
    );

    // Build graph for C3 linearization. Parent order decides C3's ties, so it
    // comes from the taxonomy (longest route from the root, then fact UID),
    // never from row order (#1059).
    const graph = orderParents(facts);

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
   * Core sample: the facts of one relation type whose left-hand side is the
   * kind (or an individual's kind) or one of its supertypes, the highest
   * supertype's first and the kind's own last, read in the caller's
   * collections (#1173). The supertypes come from
   * the specialization facts the caller can see; no collections sees nothing.
   * Errors propagate: an empty answer means there is nothing to see.
   */
  async getCoreSample(
    uid: number,
    relTypeUid: number,
    visibleCollections: number[],
  ): Promise<any[]> {
    if (visibleCollections.length === 0) return [];

    const specH = await this.gellishBaseService.getSpecializationHierarchy(
      uid,
      visibleCollections,
    );

    const results: any[] = [];
    for (const item of [...specH.facts].reverse()) {
      results.push(
        ...(await this.getRelatedFactsByRelationType(
          item.lh_object_uid,
          relTypeUid,
          visibleCollections,
        )),
      );
    }

    this.logger.debug(
      `Core sample for UID ${uid}, relation ${relTypeUid}: ${results.length} facts`,
    );
    return results;
  }

  /** The facts with `uid` on the left and relation `relTypeUid`, in the caller's collections. */
  private async getRelatedFactsByRelationType(
    uid: number,
    relTypeUid: number,
    visibleCollections: number[],
  ): Promise<any[]> {
    return this.graphService.execQuery(allRelatedFactsQueryc, [
      uid,
      [relTypeUid],
      visibleCollections,
    ]);
  }
}
