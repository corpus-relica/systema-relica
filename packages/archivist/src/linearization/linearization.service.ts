import { Injectable, Logger, Inject, forwardRef } from "@nestjs/common";
import { GraphServicePg } from "../graph/graph.service.pg";
import { GellishBaseService } from "../gellish-base/gellish-base.service";

import {
  specializationHierarchyInline,
  factsOnEitherEndQuery,
} from "../graph/queries.pg";

import { linearize } from "c3-linearization";
import { orderParents } from "./parent-order";

/** The entity's specialization hierarchy has no C3 linearization (#1047). */
export class LineageC3Error extends Error {
  constructor(
    readonly uid: number,
    reason: string,
  ) {
    super(`No C3 lineage for entity ${uid}: ${reason}`);
    this.name = "LineageC3Error";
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
      console.error("Error fetching specialization hierarchy:", error);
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
      record.get ? record.get("r").properties : record,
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
        typeof uid === "number" ? uid : parseInt(uid),
      );
    });

    return lineage[uid];
  }

  /**
   * Core sample: the facts of one relation type with the kind (or an
   * individual's kind) or one of its supertypes on either end (#1251), the
   * highest supertype's first and the kind's own last, each fact once, read
   * in the caller's collections (#1173). Which end of a fact plays which role
   * is the caller's to read from its phrase (#1248): the library stores some
   * grants backwards ("system architecture is by definition an intrinsic
   * aspect of a system"), and a fact can touch the kind in the other role
   * ("coal can have a role as a fuel", sampled for fuel). The supertypes come from
   * the specialization facts the caller can see; no collections sees nothing.
   * Each kind is read once, even one with two parents, and the top of the
   * hierarchy is read too: "anything" (730000) is never on the left of a
   * specialization fact, but it grants roles (#1201).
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
    const seen = new Set<number>();
    for (const kindUid of kindsTopFirst(specH.facts)) {
      for (const fact of await this.getFactsOnEitherEnd(
        kindUid,
        relTypeUid,
        visibleCollections,
      )) {
        // A fact between two kinds of the hierarchy is sampled for both.
        const factUid = Number(fact.fact_uid);
        if (seen.has(factUid)) continue;
        seen.add(factUid);
        results.push(fact);
      }
    }

    this.logger.debug(
      `Core sample for UID ${uid}, relation ${relTypeUid}: ${results.length} facts`,
    );
    return results;
  }

  /** The facts of relation `relTypeUid` with `uid` on either end, in the caller's collections. */
  private async getFactsOnEitherEnd(
    uid: number,
    relTypeUid: number,
    visibleCollections: number[],
  ): Promise<any[]> {
    return this.graphService.execQuery(factsOnEitherEndQuery, [
      uid,
      [relTypeUid],
      visibleCollections,
    ]);
  }
}

/**
 * The kinds of a specialization hierarchy, each once, the highest first and
 * the kind itself last. The facts run from the kind up, so the left-hand
 * sides are in that order; a kind that is only ever a right-hand side (the
 * root) is the top.
 */
function kindsTopFirst(facts: any[]): number[] {
  const lefts = new Set<number>(facts.map((f) => Number(f.lh_object_uid)));
  const tops = new Set<number>(
    facts.map((f) => Number(f.rh_object_uid)).filter((uid) => !lefts.has(uid)),
  );
  return [...lefts, ...tops].reverse();
}
