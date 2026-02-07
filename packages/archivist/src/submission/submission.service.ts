import { Injectable, Logger } from '@nestjs/common';
import { CacheService } from '../cache/cache.service';
import { UIDService } from '../uid/uid.service';
import { GraphServicePg } from '../graph/graph.service.pg';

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
      const [lh_object_uid, rh_object_uid] = this.uidService.reserveEntityUID(2);
      const [fact_uid] = this.uidService.reserveFactUID(1);

      let finalFact = Object.assign({}, fact, { fact_uid });

      // Handle temp UID for left-hand object
      if (parseInt(fact.lh_object_uid) >= 0 && parseInt(fact.lh_object_uid) <= 100) {
        finalFact = Object.assign({}, finalFact, { lh_object_uid });
      }

      // Handle temp UID for right-hand object
      if (parseInt(fact.rh_object_uid) >= 0 && parseInt(fact.rh_object_uid) <= 100) {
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
        finalFact.collection_uid || 0,
        finalFact.collection_name || 'None',
      ];

      const result = await this.graphService.execWriteQuery(factQuery, params);

      if (!result || result.length === 0) {
        return {
          success: false,
          message: 'Execution of fact insertion failed',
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

      // Update cache
      const uids = [returnFact.lh_object_uid, returnFact.rh_object_uid];
      await Promise.all(
        uids.map(async (uid) => {
          await this.cacheService.updateFactsInvolvingEntity(uid);
        }),
      );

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

    // Allocate entity UIDs for temp UIDs
    const newUIDMap: { [key: number]: number } = {};
    for (const tempUID of tempUIDs as number[]) {
      newUIDMap[tempUID] = this.uidService.reserveEntityUID(1)[0];
    }

    // Allocate fact UIDs and resolve temp UIDs
    const resolvedFacts = [];
    for (const fact of facts) {
      const { lh_object_uid, rel_type_uid, rh_object_uid } = fact;
      const fact_uid = this.uidService.reserveFactUID(1)[0];

      resolvedFacts.push(Object.assign({}, fact, {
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
      }));
    }

    console.log('resolvedFacts', resolvedFacts);

    try {
      // Start transaction
      await this.graphService.execWriteQuery('BEGIN', []);

      try {
        // Batch insert facts directly (no separate entity creation needed)
        const factValues = resolvedFacts.map(fact => {
          return `(
            ${fact.fact_uid},
            ${fact.lh_object_uid},
            ${fact.lh_object_name ? `'${fact.lh_object_name.replace(/'/g, "''")}'` : 'NULL'},
            ${fact.rh_object_uid},
            ${fact.rh_object_name ? `'${fact.rh_object_name.replace(/'/g, "''")}'` : 'NULL'},
            ${fact.rel_type_uid},
            ${fact.rel_type_name ? `'${fact.rel_type_name.replace(/'/g, "''")}'` : 'NULL'},
            ${fact.partial_definition ? `'${fact.partial_definition.replace(/'/g, "''")}'` : 'NULL'},
            ${fact.full_definition ? `'${fact.full_definition.replace(/'/g, "''")}'` : 'NULL'},
            ${fact.collection_uid || 0},
            ${fact.collection_name ? `'${fact.collection_name.replace(/'/g, "''")}'` : `'None'`},
            NOW()
          )`;
        }).join(',');

        const createFactsQuery = `
          INSERT INTO facts (
            fact_uid, lh_object_uid, lh_object_name,
            rh_object_uid, rh_object_name, rel_type_uid,
            rel_type_name, partial_definition, full_definition,
            collection_uid, collection_name, latest_update
          ) VALUES ${factValues}
          RETURNING *
        `;

        const result = await this.graphService.execWriteQuery(createFactsQuery, []);

        // Commit transaction
        await this.graphService.execWriteQuery('COMMIT', []);

        // Transform results to standard format
        const returnFacts = result.map(row => ({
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

        // Update cache
        await Promise.all(
          returnFacts.map(async (fact) => {
            await this.cacheService.appendFact(fact);
          }),
        );

        return {
          success: true,
          facts: returnFacts,
        };
      } catch (error) {
        // Rollback transaction on error
        await this.graphService.execWriteQuery('ROLLBACK', []);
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
      const [lh_object_uid, rh_object_uid] = this.uidService.reserveEntityUID(2);
      const [fact_uid] = this.uidService.reserveFactUID(1);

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
        finalFact.collection_uid || 0,
        finalFact.collection_name || 'None',
      ];

      const result = await this.graphService.execWriteQuery(factQuery, params);

      if (!result || result.length === 0) {
        return {
          success: false,
          message: 'Execution of submitDate failed',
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
        rel_type_name: 'is classified as a',
        rh_object_uid: 970178, // "collection of facts"
        rh_object_name: 'collection of facts',
        collection_uid: 0, // no collection assignment for collection creation itself
        collection_name: 'None',
        partial_definition: description || `A collection named "${name}"`,
        full_definition: description || `A collection named "${name}"`,
      };

      // Submit the classification fact through the submission service
      const result = await this.submitBinaryFact(collectionFact);

      if (result.success) {
        this.logger.log(`✅ Successfully created collection: ${name} with UID ${result.fact.lh_object_uid}`);

        return {
          success: true,
          collection: {
            uid: result.fact.lh_object_uid,
            name: name,
            description: description,
          }
        };
      } else {
        throw new Error(result.message);
      }
    } catch (error) {
      this.logger.error(`Failed to create collection: ${name}`, error);
      return {
        success: false,
        message: `Failed to create collection: ${error.message}`
      };
    }
  }
}