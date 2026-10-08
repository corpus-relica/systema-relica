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
   * Create a collection someone will own (#1288): private, so its
   * classification lives in the collection itself (only those who can see the
   * collection see it), classified as a "personal collection of facts" like
   * every default collection. Never directly under "collection of facts"
   * (970178): Prism's setup makes every such collection holding facts public.
   * Portal records the owner in Shutter.
   */
  async createCollection(name: string, description?: string, author?: string) {
    this.logger.log(`Creating collection: ${name}`);
    try {
      const collection = await this.insertOwnedCollection(
        name,
        description || `Fact collection: ${name}`,
        author,
      );
      return { success: true, collection: { ...collection, description } };
    } catch (error) {
      this.logger.error(`Failed to create collection: ${name}`, error);
      return {
        success: false,
        message: `Failed to create collection: ${error.message}`,
      };
    }
  }

  /**
   * Creates a user's default collection at signup, the same way as any
   * owned collection (#1288).
   */
  async createPersonalCollection(name: string, description?: string) {
    this.logger.log(`Creating personal collection: ${name}`);
    try {
      const collection = await this.insertOwnedCollection(
        name,
        description || `Personal fact collection: ${name}`,
      );
      return { success: true, collection: { ...collection, description } };
    } catch (error) {
      this.logger.error(`Failed to create personal collection: ${name}`, error);
      return {
        success: false,
        message: `Failed to create personal collection: ${error.message}`,
      };
    }
  }

  /**
   * One INSERT of `<name> > 1225 > personal collection of facts`, stored in
   * the collection itself. The UID is reserved first, so the fact is never
   * global, not even for a moment (it used to be inserted global and then
   * moved by a second UPDATE).
   */
  private async insertOwnedCollection(
    name: string,
    definition: string,
    author?: string,
  ): Promise<{ uid: number; name: string }> {
    // Found by NAME: entity rename refuses this kind until #1077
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
    const kindUid = Number(typeResult[0].lh_object_uid);

    const [uid] = await this.uidService.reserveEntityUID(1);
    const [factUid] = await this.uidService.reserveFactUID(1);
    await this.graphService.execWriteQuery(
      `INSERT INTO facts (
         fact_uid, lh_object_uid, lh_object_name,
         rh_object_uid, rh_object_name, rel_type_uid,
         rel_type_name, partial_definition, full_definition,
         collection_uid, collection_name, author, latest_update
       ) VALUES ($1, $2, $3, $4, 'personal collection of facts', 1225,
                 'is classified as a', $5, $5, $2, $3, $6, NOW())`,
      [factUid, uid, name, kindUid, definition, author ?? null],
    );
    this.logger.log(`✅ Created collection: ${name} (UID: ${uid})`);
    this.thingChanges?.thingChanged(uid);
    return { uid, name };
  }
}
