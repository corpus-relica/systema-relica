import { Injectable, Logger, Optional } from "@nestjs/common";
import { CacheService, taxonomyLhUids } from "../cache/cache.service";
import { UIDService } from "../uid/uid.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { ThingChangeBus } from "../events/thing-change-bus.service";

/**
 * PostgreSQL implementation of SubmissionService (default)
 * Handles fact submissions, batch operations, and collection management
 */
@Injectable()
export class SubmissionService {
  private readonly logger = new Logger(SubmissionService.name);

  constructor(
    private readonly cacheService: CacheService,
    private readonly graphService: GraphServicePg,
    private readonly uidService: UIDService,
    // Optional so specs that build the service without it keep working.
    @Optional() private readonly thingChanges?: ThingChangeBus,
  ) {}

  /**
   * Check if a UID is temporary (1-100 range)
   */
  isTempUIDP = (uid: any): boolean => {
    return parseInt(uid) >= 1 && parseInt(uid) <= 100;
  };

  /**
   * Submit a single binary fact with temp UID resolution
   */
  submitBinaryFact = async (fact: any) => {
    try {
      const [lh_object_uid, rh_object_uid] =
        await this.uidService.reserveEntityUID(2);
      const [fact_uid] = await this.uidService.reserveFactUID(1);

      let finalFact = Object.assign({}, fact, { fact_uid });

      // Handle temp UID for left-hand object
      if (
        parseInt(fact.lh_object_uid) >= 0 &&
        parseInt(fact.lh_object_uid) <= 100
      ) {
        finalFact = Object.assign({}, finalFact, { lh_object_uid });
      }

      // Handle temp UID for right-hand object
      if (
        parseInt(fact.rh_object_uid) >= 0 &&
        parseInt(fact.rh_object_uid) <= 100
      ) {
        finalFact = Object.assign({}, finalFact, { rh_object_uid });
      }

      // Insert the fact into PostgreSQL
      const factQuery = `
        INSERT INTO facts (
          fact_uid, lh_object_uid, lh_object_name,
          rh_object_uid, rh_object_name, rel_type_uid,
          rel_type_name, partial_definition, full_definition,
          collection_uid, collection_name, latest_update
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW()
        ) RETURNING *
      `;

      const params = [
        finalFact.fact_uid,
        finalFact.lh_object_uid,
        finalFact.lh_object_name || null,
        finalFact.rh_object_uid,
        finalFact.rh_object_name || null,
        finalFact.rel_type_uid,
        finalFact.rel_type_name || null,
        finalFact.partial_definition || null,
        finalFact.full_definition || null,
        finalFact.collection_uid ?? null,
        finalFact.collection_name || null,
      ];

      const result = await this.graphService.execWriteQuery(factQuery, params);

      if (!result || result.length === 0) {
        return {
          success: false,
          message: "Execution of fact insertion failed",
        };
      }

      // Transform to standard format (only return essential fields)
      const returnFact = {
        fact_uid: result[0].fact_uid,
        lh_object_uid: result[0].lh_object_uid,
        lh_object_name: result[0].lh_object_name,
        rh_object_uid: result[0].rh_object_uid,
        rh_object_name: result[0].rh_object_name,
        rel_type_uid: result[0].rel_type_uid,
        rel_type_name: result[0].rel_type_name,
        partial_definition: result[0].partial_definition,
        full_definition: result[0].full_definition,
        collection_uid: result[0].collection_uid,
        collection_name: result[0].collection_name,
      };

      return {
        success: true,
        fact: returnFact,
      };
    } catch (error) {
      this.logger.error(`Error in submitBinaryFact: ${error.message}`);
      return { success: false, message: error.message };
    }
  };

  /**
   * Submit multiple binary facts with batch temp UID resolution
   */
  submitBinaryFacts = async (facts: any[]) => {
    this.logger.log(`/////  submitBinaryFacts  /////`);
    this.logger.log(facts);

    // Collect all temp UIDs
    const tempUIDs = Array.from(
      facts
        .reduce((acc, fact) => {
          if (this.isTempUIDP(fact.lh_object_uid)) acc.add(fact.lh_object_uid);
          if (this.isTempUIDP(fact.rh_object_uid)) acc.add(fact.rh_object_uid);
          if (this.isTempUIDP(fact.rel_type_uid)) acc.add(fact.rel_type_uid);
          return acc;
        }, new Set())
        .values(),
    );

    // Allocate entity UIDs for temp UIDs (one batch round trip)
    const newUIDMap: { [key: number]: number } = {};
    if (tempUIDs.length > 0) {
      const entityUids = await this.uidService.reserveEntityUID(
        tempUIDs.length,
      );
      (tempUIDs as number[]).forEach((tempUID, i) => {
        newUIDMap[tempUID] = entityUids[i];
      });
    }

    // Allocate fact UIDs (one batch round trip) and resolve temp UIDs
    const factUids =
      facts.length > 0
        ? await this.uidService.reserveFactUID(facts.length)
        : [];
    const resolvedFacts = [];
    for (const [i, fact] of facts.entries()) {
      const { lh_object_uid, rel_type_uid, rh_object_uid } = fact;
      const fact_uid = factUids[i];

      resolvedFacts.push(
        Object.assign({}, fact, {
          fact_uid,
          lh_object_uid: this.isTempUIDP(lh_object_uid)
            ? newUIDMap[lh_object_uid]
            : lh_object_uid,
          rh_object_uid: this.isTempUIDP(rh_object_uid)
            ? newUIDMap[rh_object_uid]
            : rh_object_uid,
          rel_type_uid: this.isTempUIDP(rel_type_uid)
            ? newUIDMap[rel_type_uid]
            : rel_type_uid,
        }),
      );
    }

    console.log("resolvedFacts", resolvedFacts);

    try {
      // Start transaction
      await this.graphService.execWriteQuery("BEGIN", []);

      try {
        // Batch insert facts directly (no separate entity creation needed)
        const factValues = resolvedFacts
          .map((fact) => {
            return `(
            ${fact.fact_uid},
            ${fact.lh_object_uid},
            ${fact.lh_object_name ? `'${fact.lh_object_name.replace(/'/g, "''")}'` : "NULL"},
            ${fact.rh_object_uid},
            ${fact.rh_object_name ? `'${fact.rh_object_name.replace(/'/g, "''")}'` : "NULL"},
            ${fact.rel_type_uid},
            ${fact.rel_type_name ? `'${fact.rel_type_name.replace(/'/g, "''")}'` : "NULL"},
            ${fact.partial_definition ? `'${fact.partial_definition.replace(/'/g, "''")}'` : "NULL"},
            ${fact.full_definition ? `'${fact.full_definition.replace(/'/g, "''")}'` : "NULL"},
            ${fact.collection_uid ?? "NULL"},
            ${fact.collection_name ? `'${fact.collection_name.replace(/'/g, "''")}'` : "NULL"},
            NOW()
          )`;
          })
          .join(",");

        const createFactsQuery = `
          INSERT INTO facts (
            fact_uid, lh_object_uid, lh_object_name,
            rh_object_uid, rh_object_name, rel_type_uid,
            rel_type_name, partial_definition, full_definition,
            collection_uid, collection_name, latest_update
          ) VALUES ${factValues}
          RETURNING *
        `;

        const result = await this.graphService.execWriteQuery(
          createFactsQuery,
          [],
        );

        // Commit transaction
        await this.graphService.execWriteQuery("COMMIT", []);

        // Transform results to standard format
        const returnFacts = result.map((row) => ({
          fact_uid: row.fact_uid,
          lh_object_uid: row.lh_object_uid,
          lh_object_name: row.lh_object_name,
          rh_object_uid: row.rh_object_uid,
          rh_object_name: row.rh_object_name,
          rel_type_uid: row.rel_type_uid,
          rel_type_name: row.rel_type_name,
          partial_definition: row.partial_definition,
          full_definition: row.full_definition,
          collection_uid: row.collection_uid,
          collection_name: row.collection_name,
        }));

        await this.cacheService.reconcile(taxonomyLhUids(returnFacts));

        return {
          success: true,
          facts: returnFacts,
        };
      } catch (error) {
        // Rollback transaction on error
        await this.graphService.execWriteQuery("ROLLBACK", []);
        throw error;
      }
    } catch (error) {
      this.logger.error(`Error in submitBinaryFacts: ${error.message}`);
      return { success: false, message: error.message };
    }
  };

  /**
   * Submit a date fact
   */
  submitDate = async (fact: any) => {
    try {
      const [fact_uid] = await this.uidService.reserveFactUID(1);

      const finalFact = Object.assign({}, fact, { fact_uid });

      // Insert the fact into PostgreSQL
      const factQuery = `
        INSERT INTO facts (
          fact_uid, lh_object_uid, lh_object_name,
          rh_object_uid, rh_object_name, rel_type_uid,
          rel_type_name, partial_definition, full_definition,
          collection_uid, collection_name, latest_update
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW()
        ) RETURNING *
      `;

      const params = [
        finalFact.fact_uid,
        finalFact.lh_object_uid,
        finalFact.lh_object_name || null,
        finalFact.rh_object_uid,
        finalFact.rh_object_name || null,
        finalFact.rel_type_uid,
        finalFact.rel_type_name || null,
        finalFact.partial_definition || null,
        finalFact.full_definition || null,
        finalFact.collection_uid ?? null,
        finalFact.collection_name || null,
      ];

      const result = await this.graphService.execWriteQuery(factQuery, params);

      if (!result || result.length === 0) {
        return {
          success: false,
          message: "Execution of submitDate failed",
        };
      }

      // Transform to standard format (only return essential fields)
      const returnFact = {
        fact_uid: result[0].fact_uid,
        lh_object_uid: result[0].lh_object_uid,
        lh_object_name: result[0].lh_object_name,
        rh_object_uid: result[0].rh_object_uid,
        rh_object_name: result[0].rh_object_name,
        rel_type_uid: result[0].rel_type_uid,
        rel_type_name: result[0].rel_type_name,
        partial_definition: result[0].partial_definition,
        full_definition: result[0].full_definition,
        collection_uid: result[0].collection_uid,
        collection_name: result[0].collection_name,
      };

      return {
        success: true,
        fact: returnFact,
      };
    } catch (error) {
      this.logger.error(`Error in submitDate: ${error.message}`);
      return { success: false, message: error.message };
    }
  };

  /**
   * Create a new collection
   */
  async createCollection(name: string, description?: string) {
    this.logger.log(`Creating collection: ${name}`);

    try {
      // Create the collection as an individual classified under "collection of facts" (UID 970178)
      const collectionFact = {
        lh_object_uid: 1, // temp UID that will be resolved
        lh_object_name: name,
        rel_type_uid: 1225, // "is classified as a" relation
        rel_type_name: "is classified as a",
        rh_object_uid: 970178, // "collection of facts"
        rh_object_name: "collection of facts",
        collection_uid: null, // no collection assignment for collection creation itself
        collection_name: null,
        partial_definition: description || `A collection named "${name}"`,
        full_definition: description || `A collection named "${name}"`,
      };

      // Submit the classification fact through the submission service
      const result = await this.submitBinaryFact(collectionFact);

      if (result.success) {
        this.logger.log(
          `✅ Successfully created collection: ${name} with UID ${result.fact.lh_object_uid}`,
        );
        this.thingChanges?.thingChanged(result.fact.lh_object_uid);

        return {
          success: true,
          collection: {
            uid: result.fact.lh_object_uid,
            name: name,
            description: description,
          },
        };
      } else {
        throw new Error(result.message);
      }
    } catch (error) {
      this.logger.error(`Failed to create collection: ${name}`, error);
      return {
        success: false,
        message: `Failed to create collection: ${error.message}`,
      };
    }
  }

  /**
   * Creates a personal fact collection classified under "personal collection of facts"
   * (a specialization of "collection of facts").
   * The "personal collection of facts" UID is resolved from the ontology at runtime.
   */
  async createPersonalCollection(name: string, description?: string) {
    this.logger.log(`Creating personal collection: ${name}`);

    try {
      // Look up the UID of "personal collection of facts" type. Found by
      // NAME: entity rename refuses this kind until #1077
      // (EntityRetrievalService.renameRefusal mirrors this predicate).
      const typeResult = await this.graphService.execQuery(
        `SELECT lh_object_uid FROM facts
         WHERE lh_object_name = 'personal collection of facts'
           AND rel_type_uid = 1146
           AND rh_object_uid = 970178
         LIMIT 1`,
        [],
      );

      if (!typeResult || typeResult.length === 0) {
        throw new Error(
          '"personal collection of facts" type not found — run Prism setup first',
        );
      }

      const personalCollTypeUid =
        typeof typeResult[0].lh_object_uid === "string"
          ? parseInt(typeResult[0].lh_object_uid, 10)
          : typeResult[0].lh_object_uid;

      // Create the collection classified as "personal collection of facts"
      const collectionFact = {
        lh_object_uid: 1, // temp UID that will be resolved
        lh_object_name: name,
        rel_type_uid: 1225,
        rel_type_name: "is classified as a",
        rh_object_uid: personalCollTypeUid,
        rh_object_name: "personal collection of facts",
        collection_uid: null,
        collection_name: null,
        partial_definition: description || `Personal fact collection: ${name}`,
        full_definition: description || `Personal fact collection: ${name}`,
      };

      const result = await this.submitBinaryFact(collectionFact);

      if (result.success) {
        const uid = result.fact.lh_object_uid;
        this.logger.log(
          `✅ Created personal collection: ${name} (UID: ${uid})`,
        );

        // Self-referential scoping: the collection's own fact should belong to itself
        // Update the fact's collection_uid to point to itself
        await this.graphService.execWriteQuery(
          `UPDATE facts SET collection_uid = $1, collection_name = $2
           WHERE fact_uid = $3`,
          [uid, name, result.fact.fact_uid],
        );
        this.thingChanges?.thingChanged(uid);

        return {
          success: true,
          collection: { uid, name, description },
        };
      } else {
        throw new Error(result.message);
      }
    } catch (error) {
      this.logger.error(`Failed to create personal collection: ${name}`, error);
      return {
        success: false,
        message: `Failed to create personal collection: ${error.message}`,
      };
    }
  }
}
