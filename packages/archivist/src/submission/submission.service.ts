import { Injectable, Logger, Optional } from "@nestjs/common";
import { CacheService } from "../cache/cache.service";
import { UIDService } from "../uid/uid.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { ThingChangeBus } from "../events/thing-change-bus.service";
import { Uid } from "@relica/types";

/**
 * PostgreSQL implementation of SubmissionService (default)
 * Handles collection creation; fact batches go through FactService (#1263).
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
  ): Promise<{ uid: Uid; name: string }> {
    // Found by NAME: entity rename refuses this kind until #1077
    // (EntityRetrievalService.renameRefusal mirrors this predicate).
    const typeResult = await this.graphService.execQuery(
      `SELECT lh_object_uid FROM facts
       WHERE lh_object_name = 'personal collection of facts'
         AND rel_type_uid = '1146'
         AND rh_object_uid = '970178'
       LIMIT 1`,
      [],
    );
    if (!typeResult || typeResult.length === 0) {
      throw new Error(
        '"personal collection of facts" type not found — run Prism setup first',
      );
    }
    const kindUid = typeResult[0].lh_object_uid;

    const [uid] = await this.uidService.reserveEntityUID(1);
    const [factUid] = await this.uidService.reserveFactUID(1);
    await this.graphService.execWriteQuery(
      `INSERT INTO facts (
         fact_uid, lh_object_uid, lh_object_name,
         rh_object_uid, rh_object_name, rel_type_uid,
         rel_type_name, partial_definition, full_definition,
         collection_uid, collection_name, author, latest_update
       ) VALUES ($1, $2, $3, $4, 'personal collection of facts', '1225',
                 'is classified as a', $5, $5, $2, $3, $6, NOW())`,
      [factUid, uid, name, kindUid, definition, author ?? null],
    );
    this.logger.log(`✅ Created collection: ${name} (UID: ${uid})`);
    this.thingChanges?.thingChanged(uid);
    return { uid, name };
  }
}
