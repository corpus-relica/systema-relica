import { Injectable, OnModuleInit } from '@nestjs/common';
import { GraphServicePg } from '../graph/graph.service.pg';

/**
 * PostgreSQL implementation of UID Service
 * Manages unique ID generation for facts and entities
 */
@Injectable()
export class UIDService implements OnModuleInit {
  // Separate tracking for fact UIDs and entity UIDs
  private factUidHighest: number = 2000000000; // Fact UID range: 2B-3B
  private entityUidHighest: number = 1000000000; // Entity UID range: 1B-2B

  constructor(private readonly graphService: GraphServicePg) {}

  async onModuleInit() {
    console.log('UIDService (PostgreSQL): onModuleInit called.');

    // Initialize fact UID range (2,000,000,000 to 2,999,999,999)
    const factMin = 2000000000;
    const factMax = 2999999999;

    try {
      const factQuery = `
        SELECT MAX(fact_uid) as max_uid
        FROM facts
        WHERE fact_uid >= $1 AND fact_uid <= $2
      `;

      const factResult = await this.graphService.execQuery(factQuery, [
        factMin,
        factMax,
      ]);

      if (factResult && factResult.length > 0 && factResult[0].max_uid) {
        this.factUidHighest = parseInt(factResult[0].max_uid);
      } else {
        this.factUidHighest = factMin;
      }
    } catch (error) {
      console.error('Error initializing fact UID range:', error);
      this.factUidHighest = factMin;
    }

    // Initialize entity UID range (1,000,000,000 to 1,999,999,999)
    const entityMin = 1000000000;
    const entityMax = 1999999999;

    try {
      const entityQuery = `
        SELECT GREATEST(
          COALESCE(MAX(lh_object_uid), 0),
          COALESCE(MAX(rh_object_uid), 0)
        ) as max_uid
        FROM facts
        WHERE (lh_object_uid >= $1 AND lh_object_uid <= $2)
           OR (rh_object_uid >= $1 AND rh_object_uid <= $2)
      `;

      const entityResult = await this.graphService.execQuery(entityQuery, [
        entityMin,
        entityMax,
      ]);

      if (entityResult && entityResult.length > 0 && entityResult[0].max_uid) {
        this.entityUidHighest = parseInt(entityResult[0].max_uid);
      } else {
        this.entityUidHighest = entityMin;
      }
    } catch (error) {
      console.error('Error initializing entity UID range:', error);
      this.entityUidHighest = entityMin;
    }

    console.log(
      `UIDService (PostgreSQL) initialized - Fact UID: ${this.factUidHighest}, Entity UID: ${this.entityUidHighest}`,
    );
  }

  /**
   * @deprecated Use reserveFactUID() or reserveEntityUID() instead
   * Generic UID reservation - defaults to entity UIDs for backward compatibility
   * @param n Number of UIDs to reserve (default: 1)
   * @returns Array of reserved UIDs
   */
  reserveUID = (n = 1): number[] => {
    console.warn(
      'reserveUID() is deprecated. Use reserveFactUID() or reserveEntityUID() instead.',
    );
    return this.reserveEntityUID(n);
  };

  /**
   * Reserve UIDs for fact_uid column (facts/relationships)
   * Range: 2,000,000,000 to 2,999,999,999
   * Pure in-memory allocation for speed
   */
  reserveFactUID(n = 1): number[] {
    const MAX = 2999999999;

    // Pure in-memory increment - no database query
    const uids: number[] = [];
    for (let i = 0; i < n; i++) {
      this.factUidHighest++;
      if (this.factUidHighest > MAX) {
        throw new Error(`Fact UID range exhausted! Exceeded ${MAX}`);
      }
      uids.push(this.factUidHighest);
    }

    return uids;
  }

  /**
   * Reserve UIDs for entity columns (lh_object_uid, rh_object_uid)
   * Range: 1,000,000,000 to 1,999,999,999
   * Pure in-memory allocation for speed
   */
  reserveEntityUID(n = 1): number[] {
    const MAX = 1999999999;

    console.log(`Reserving ${n} entity UIDs...`);
    console.log(`Current highest entity UID: ${this.entityUidHighest}`);

    // Pure in-memory increment - no database query
    const uids: number[] = [];
    for (let i = 0; i < n; i++) {
      this.entityUidHighest++;
      if (this.entityUidHighest > MAX) {
        throw new Error(`Entity UID range exhausted! Exceeded ${MAX}`);
      }
      uids.push(this.entityUidHighest);
    }

    return uids;
  }

  /**
   * Get the current highest UID value
   * @deprecated Use getFactUidHighest() or getEntityUidHighest() instead
   */
  getCurrentHighestValue(): number {
    return this.entityUidHighest;
  }

  /**
   * Get the current highest fact UID value
   */
  getFactUidHighest(): number {
    return this.factUidHighest;
  }

  /**
   * Get the current highest entity UID value
   */
  getEntityUidHighest(): number {
    return this.entityUidHighest;
  }

  /**
   * Sync with database to ensure we have the latest highest UIDs
   * Useful after batch operations or when multiple services are writing
   */
  async syncWithDatabase(): Promise<void> {
    // Sync fact UID range
    const factMin = 2000000000;
    const factMax = 2999999999;

    try {
      const factQuery = `
        SELECT MAX(fact_uid) as max_uid
        FROM facts
        WHERE fact_uid >= $1 AND fact_uid <= $2
      `;

      const factResult = await this.graphService.execQuery(factQuery, [
        factMin,
        factMax,
      ]);

      if (factResult && factResult.length > 0 && factResult[0].max_uid) {
        const dbHighest = parseInt(factResult[0].max_uid);
        if (dbHighest > this.factUidHighest) {
          this.factUidHighest = dbHighest;
          console.log(
            `UIDService: Synced fact UIDs, new highest: ${this.factUidHighest}`,
          );
        }
      }
    } catch (error) {
      console.error('Error syncing fact UID range:', error);
    }

    // Sync entity UID range
    const entityMin = 1000000000;
    const entityMax = 1999999999;

    try {
      const entityQuery = `
        SELECT GREATEST(
          COALESCE(MAX(lh_object_uid), 0),
          COALESCE(MAX(rh_object_uid), 0)
        ) as max_uid
        FROM facts
        WHERE (lh_object_uid >= $1 AND lh_object_uid <= $2)
           OR (rh_object_uid >= $1 AND rh_object_uid <= $2)
      `;

      const entityResult = await this.graphService.execQuery(entityQuery, [
        entityMin,
        entityMax,
      ]);

      if (entityResult && entityResult.length > 0 && entityResult[0].max_uid) {
        const dbHighest = parseInt(entityResult[0].max_uid);
        if (dbHighest > this.entityUidHighest) {
          this.entityUidHighest = dbHighest;
          console.log(
            `UIDService: Synced entity UIDs, new highest: ${this.entityUidHighest}`,
          );
        }
      }
    } catch (error) {
      console.error('Error syncing entity UID range:', error);
    }
  }
}
