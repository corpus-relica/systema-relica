import { Injectable, Logger, Optional } from "@nestjs/common";
import {
  DELETE_DENIED_MESSAGE,
  DeleteScope,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";

import { CacheService, taxonomyLhUids } from "../cache/cache.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { FactService } from "../fact/fact.service";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import { ThingChangeBus } from "../events/thing-change-bus.service";
import { classifyDeleteAccess, DeleteDeniedError } from "../fact/delete-access";
import { METHOD_KIND_UID } from "../method-runtime/method-definition.constants";

/** Entity rename refusals (#1074); see `renameRefusal`. */
export const RENAME_COLLECTION_REFUSAL =
  "Collections are renamed through collection update, which also renames them on their facts";
export const RENAME_METHOD_REFUSAL =
  "Method definitions cannot be renamed yet: callers invoke them by name (#1077)";
export const RENAME_SYSTEM_KIND_REFUSAL =
  "System kinds cannot be renamed yet: the platform finds them by name (#1077)";

@Injectable()
export class EntityRetrievalService {
  private readonly logger = new Logger(EntityRetrievalService.name);

  constructor(
    private readonly cacheService: CacheService,
    private readonly graphService: GraphServicePg,
    private readonly factService: FactService,
    // Optional so specs that build the service without them keep working;
    // CoreModule always provides both.
    @Optional() private readonly deletionEvents?: DeletionEventBus,
    @Optional() private readonly thingChanges?: ThingChangeBus,
  ) {}

  /**
   * With a caller scope, each collection carries `writable`: whether that
   * caller may write facts to it, by the create rule (#1102). The Modelling
   * collection dropdown lists only those, so the rule stays here.
   */
  async getCollections(
    includeCounts: boolean = false,
    visibleCollections?: number[],
    callerScope?: DeleteScope,
  ) {
    const foo = await this.cacheService.allDescendantsOf(970178); // 970187 : collection of facts
    foo.push(970178);
    this.logger.verbose("Getting collections");
    this.logger.verbose(foo);

    const result = [];
    for (const uid of foo) {
      // Internal call: query classified instances unscoped to discover all collection entities.
      // Application-level filtering by visibleCollections happens below.
      const query = `SELECT * FROM facts WHERE rh_object_uid = $1 AND rel_type_uid = 1225`;
      const rawResult = await this.graphService.execQuery(query, [uid]);
      const individuals = rawResult;
      if (individuals.length > 0) {
        for (const f of individuals) {
          // If visibleCollections provided, filter to only visible ones
          if (
            visibleCollections?.length &&
            !visibleCollections.includes(f.lh_object_uid)
          ) {
            continue;
          }

          const collection: any = {
            name: f.lh_object_name,
            uid: f.lh_object_uid,
            description: f.partial_definition || f.full_definition,
          };
          if (callerScope) {
            collection.writable =
              classifyDeleteAccess(f.lh_object_uid, callerScope) === "allowed";
          }

          // Include fact count if requested
          if (includeCounts) {
            collection.factCount = await this.getCollectionFactCount(
              f.lh_object_uid,
            );
          }

          result.push(collection);
        }
      }
    }
    return result;
  }

  async getCollectionFactCount(collectionUid: number): Promise<number> {
    const query = `
      SELECT COUNT(*) as "factCount"
      FROM facts
      WHERE collection_uid = $1
    `;

    try {
      const result = await this.graphService.execQuery(query, [collectionUid]);
      if (result && result.length > 0 && result[0]) {
        const count = result[0].factCount;
        return parseInt(count) || 0;
      }
      return 0;
    } catch (error) {
      this.logger.error(
        `Error counting facts for collection ${collectionUid}:`,
        error,
      );
      return 0;
    }
  }

  /**
   * Rename / redescribe a collection (#1072). `scope` describes the caller
   * (Portal builds it from the session); `null` is an internal caller.
   *
   * The rules, all checked before any write:
   * - system collections are refused for everyone;
   * - a caller may rename their own default collection (its only writable
   *   collection), an admin any collection they can see: exactly
   *   `classifyDeleteAccess` on the collection itself. Unlike deleting,
   *   renaming loses nothing, so a caller's own default is allowed;
   * - the collection's 1225 can be stored elsewhere or be global, so it is
   *   checked on its own stored collection too.
   * Every denial is the one opaque UPDATE_DENIED_MESSAGE.
   */
  async updateCollection(
    collectionUid: number,
    newName: string,
    newDescription: string | undefined,
    scope: DeleteScope | null,
  ): Promise<{
    success: boolean;
    collection?: {
      uid: number;
      name: string;
      description?: string;
      updatedFactCount: number;
    };
    error?: string;
  }> {
    this.logger.log(
      `Updating collection ${collectionUid} with name: ${newName}`,
    );

    const SYSTEM_COLLECTIONS = [1049, 970178]; // facts about concepts, collection of facts
    if (SYSTEM_COLLECTIONS.includes(collectionUid)) {
      return {
        success: false,
        error:
          "Cannot rename system collections. System collections are protected to maintain data integrity.",
      };
    }

    if (classifyDeleteAccess(collectionUid, scope) !== "allowed") {
      return { success: false, error: UPDATE_DENIED_MESSAGE };
    }

    // Start transaction for atomic updates
    const client = await this.graphService.getClient();

    try {
      await client.query("BEGIN");

      // The collection's own classification, wherever it is stored
      const classificationRows = (
        await client.query(
          `SELECT fact_uid, collection_uid
           FROM facts
           WHERE lh_object_uid = $1 AND rel_type_uid = 1225`,
          [collectionUid],
        )
      ).rows;

      if (
        classificationRows.some(
          (row) =>
            classifyDeleteAccess(row.collection_uid, scope) !== "allowed",
        )
      ) {
        throw new Error(UPDATE_DENIED_MESSAGE);
      }

      // Step 1: Update collection entity (classification fact)
      const updateCollectionQuery = `
        UPDATE facts
        SET lh_object_name = $2,
            partial_definition = $3,
            full_definition = $3
        WHERE lh_object_uid = $1 AND rel_type_uid = 1225
        RETURNING *
      `;

      const collectionResult = await client.query(updateCollectionQuery, [
        collectionUid,
        newName,
        newDescription || null,
      ]);

      if (collectionResult.rows.length === 0) {
        throw new Error(`Collection entity not found for UID ${collectionUid}`);
      }

      // Step 2: Update all referencing facts with new collection name
      const updateFactsQuery = `
        UPDATE facts
        SET collection_name = $2
        WHERE collection_uid = $1
      `;

      const factsResult = await client.query(updateFactsQuery, [
        collectionUid,
        newName,
      ]);

      const updatedFactCount = factsResult.rowCount || 0;

      // Commit the transaction
      await client.query("COMMIT");
      this.thingChanges?.thingChanged(collectionUid);

      this.logger.log(
        `Successfully updated collection ${collectionUid}: ${updatedFactCount} facts updated`,
      );

      return {
        success: true,
        collection: {
          uid: collectionUid,
          name: newName,
          description: newDescription,
          updatedFactCount,
        },
      };
    } catch (error) {
      // Rollback transaction on error
      await client.query("ROLLBACK");
      this.logger.error(`Error updating collection ${collectionUid}:`, error);

      return {
        success: false,
        error:
          error.message || "Unknown error occurred during collection update",
      };
    } finally {
      // Always release the client
      client.release();
    }
  }

  /**
   * Rename an entity by UID. The entity's name is denormalized as a string
   * across many fact columns, so this replaces it in every UID-paired name
   * column — but ONLY on rows whose paired UID equals `entityUid`. The update
   * is string-discovered yet strictly UID-filtered, so homonymous entities
   * (same name, different UID) are never touched. Runs in a single transaction.
   *
   * `scope` describes the caller (#1074; Portal builds it from the session);
   * `null` is an internal caller and skips the caller rules. Checked before
   * any write:
   * - every fact defining the entity (1146/1225/1726, entity on the left)
   *   must be in a collection the caller may write (`classifyDeleteAccess`:
   *   own default, or visible for an admin; global = admin only); an entity
   *   with no defining fact is refused. Denials are the opaque
   *   UPDATE_DENIED_MESSAGE;
   * - only then (so an unseen entity never reveals what it is),
   *   `renameRefusal`: collection entities, method definitions and the system
   *   kinds the platform finds by name are refused for everyone.
   */
  async renameEntity(
    entityUid: number,
    newName: string,
    scope: DeleteScope | null,
  ): Promise<{
    success: boolean;
    entity_uid?: number;
    new_name?: string;
    updatedRowCount?: number;
    error?: string;
  }> {
    this.logger.log(`Renaming entity ${entityUid} -> "${newName}"`);

    // Hardcoded whitelist of (name column, paired UID column) pairs — NOT user
    // input, so the identifier interpolation below is injection-safe.
    const renameTargets: Array<{
      nameCol: string;
      uidCol: string;
      extraWhere?: string;
    }> = [
      {
        nameCol: "lh_object_name",
        uidCol: "lh_object_uid",
        // Self-referential 1981/1986 facts carry an AUTHORED phrase (synonym /
        // inverse phrase, #872) in lh_object_name — the phrase is not the
        // entity's name and must survive a rename. rh_object_name on those
        // same rows IS the canonical name and is updated by the rh pair.
        extraWhere:
          "AND NOT (rel_type_uid IN (1981, 1986) AND lh_object_uid = rh_object_uid)",
      },
      { nameCol: "rh_object_name", uidCol: "rh_object_uid" },
      { nameCol: "rel_type_name", uidCol: "rel_type_uid" },
      { nameCol: "lh_role_name", uidCol: "lh_role_uid" },
      { nameCol: "rh_role_name", uidCol: "rh_role_uid" },
      { nameCol: "uom_name", uidCol: "uom_uid" },
      { nameCol: "lh_context_name", uidCol: "lh_context_uid" },
      { nameCol: "validity_context_name", uidCol: "validity_context_uid" },
    ];

    // Start transaction for atomic updates
    const client = await this.graphService.getClient();

    try {
      await client.query("BEGIN");

      const definingRows = (
        await client.query(
          `SELECT fact_uid, rel_type_uid, rh_object_uid, lh_object_name,
                  collection_uid
           FROM facts
           WHERE lh_object_uid = $1 AND rel_type_uid IN (1146, 1225, 1726)`,
          [entityUid],
        )
      ).rows;

      if (
        scope !== null &&
        (definingRows.length === 0 ||
          definingRows.some(
            (row) =>
              classifyDeleteAccess(row.collection_uid, scope) !== "allowed",
          ))
      ) {
        throw new Error(UPDATE_DENIED_MESSAGE);
      }

      const refusal = await this.renameRefusal(client, definingRows);
      if (refusal) throw new Error(refusal);

      let updatedRowCount = 0;
      for (const { nameCol, uidCol, extraWhere } of renameTargets) {
        const res = await client.query(
          `UPDATE facts
             SET ${nameCol} = $2, updated_at = CURRENT_TIMESTAMP
           WHERE ${uidCol} = $1 ${extraWhere ?? ""}`,
          [entityUid, newName],
        );
        updatedRowCount += res.rowCount || 0;
      }

      await client.query("COMMIT");
      this.thingChanges?.entityRenamed(entityUid);

      this.logger.log(
        `Renamed entity ${entityUid}: ${updatedRowCount} fact slots updated`,
      );

      return {
        success: true,
        entity_uid: entityUid,
        new_name: newName,
        updatedRowCount,
      };
    } catch (error) {
      // Rollback transaction on error
      await client.query("ROLLBACK");
      this.logger.error(`Error renaming entity ${entityUid}:`, error);

      return {
        success: false,
        error: error.message || "Unknown error occurred during entity rename",
      };
    } finally {
      // Always release the client
      client.release();
    }
  }

  /**
   * Entities entity rename refuses for everyone, whatever the caller may
   * write (#1074). `definingRows` are the entity's 1146/1225/1726 facts.
   *
   * - Collection entities are renamed through collection update (#1072),
   *   which also rewrites `collection_name` on their facts.
   * - Method definitions and the system kinds below are refused only because
   *   the platform finds them by NAME. TEMPORARY: #1077 (identity by UID)
   *   removes this guard. The system-kind predicates mirror the lookups
   *   exactly — MethodRegistry.resolveMethodDefKindUid,
   *   getPublicCollectionUids, SubmissionService.createPersonalCollection —
   *   so change them together.
   */
  private async renameRefusal(
    client: { query: (sql: string, params?: any[]) => Promise<any> },
    definingRows: any[],
  ): Promise<string | null> {
    const isRow = (row: any, rel: number, rh: number, name: string) =>
      Number(row.rel_type_uid) === rel &&
      Number(row.rh_object_uid) === rh &&
      row.lh_object_name === name;
    if (
      definingRows.some(
        (row) =>
          isRow(row, 1146, METHOD_KIND_UID, "Relica method definition") ||
          isRow(row, 1146, 970178, "personal collection of facts") ||
          isRow(row, 1225, 1330, "public fact collections"),
      )
    ) {
      return RENAME_SYSTEM_KIND_REFUSAL;
    }

    const classifiers = definingRows
      .filter((row) => Number(row.rel_type_uid) === 1225)
      .map((row) => Number(row.rh_object_uid));
    if (classifiers.length === 0) return null;

    const collectionKinds = new Set(
      [970178, ...(await this.cacheService.allDescendantsOf(970178))].map(
        Number,
      ),
    );
    if (classifiers.some((uid) => collectionKinds.has(uid))) {
      return RENAME_COLLECTION_REFUSAL;
    }

    const methodKinds = (
      await client.query(
        `SELECT 1 FROM facts
         WHERE lh_object_uid = ANY($1::bigint[])
           AND rel_type_uid = 1146 AND rh_object_uid = $2
         LIMIT 1`,
        [classifiers, METHOD_KIND_UID],
      )
    ).rows;
    return methodKinds.length > 0 ? RENAME_METHOD_REFUSAL : null;
  }

  /**
   * Delete a collection and every fact in it (#1061).
   *
   * The rules live here, at the data (#1045); `scope` only describes the
   * caller. Portal builds it from the session, Shutter describes itself as an
   * admin that sees only the collection it tears down, and `null` means an
   * in-process internal caller (never accepted over the wire).
   *
   * - a system collection: refused (policy, not identity);
   * - a non-admin: refused before any lookup. There is no ownership record
   *   for a non-default collection yet, and nobody may delete their own
   *   default, so a non-admin can delete nothing;
   * - an admin: only a collection they can see, and never their own default.
   *   `writableCollections` is exactly the caller's default (`toDeleteScope`);
   * - every row the delete touches outside the collection's own facts (its
   *   1225 classification and 1227/4730 memberships, which can sit in other
   *   collections or be global) must be deletable by the caller too.
   *
   * A denial is the opaque DELETE_DENIED_MESSAGE. An admin may learn that a
   * collection does not exist ("Collection not found"), which Shutter's
   * account teardown relies on to treat an already-gone collection as done.
   *
   * Facts are always deleted: clearing them to NULL made them global, readable
   * by every user, and moving them into 1049 made them public.
   */
  async deleteCollection(
    collectionUid: number,
    scope: DeleteScope | null,
  ): Promise<{
    success: boolean;
    deletedCollection?: {
      uid: number;
      name: string;
    };
    affectedFacts?: {
      count: number;
      action: "deleted";
    };
    error?: string;
  }> {
    this.logger.log(`Deleting collection ${collectionUid}`);

    // System collection protection - prevent deletion of core collections
    const SYSTEM_COLLECTIONS = [1049, 970178]; // facts about concepts, collection of facts
    if (SYSTEM_COLLECTIONS.includes(collectionUid)) {
      return {
        success: false,
        error:
          "Cannot delete system collections. System collections are protected to maintain data integrity.",
      };
    }

    if (
      scope !== null &&
      (!scope.isAdmin ||
        !scope.visibleCollections.includes(collectionUid) ||
        scope.writableCollections.includes(collectionUid))
    ) {
      return { success: false, error: DELETE_DENIED_MESSAGE };
    }

    // Start transaction for atomic deletion
    const client = await this.graphService.getClient();

    try {
      await client.query("BEGIN");

      // The collection's own classification, wherever it is stored
      const classificationRows = (
        await client.query(
          `SELECT fact_uid, lh_object_name AS name, collection_uid
           FROM facts
           WHERE lh_object_uid = $1 AND rel_type_uid = 1225`,
          [collectionUid],
        )
      ).rows;

      if (classificationRows.length === 0) {
        throw new Error(`Collection not found for UID ${collectionUid}`);
      }

      const collectionName = classificationRows[0].name;

      // Membership/registration facts about the collection entity: not
      // filtered by collection, so they are checked on their own collection.
      const membershipRows = (
        await client.query(
          `SELECT fact_uid, collection_uid
           FROM facts
           WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
             AND rel_type_uid IN (1227, 4730)`,
          [collectionUid],
        )
      ).rows;

      // All or nothing, before any write. The collection's own facts need no
      // check: their collection is the one verified above.
      if (
        [...classificationRows, ...membershipRows].some(
          (row) =>
            classifyDeleteAccess(row.collection_uid, scope) !== "allowed",
        )
      ) {
        throw new DeleteDeniedError();
      }

      // Every fact this teardown deletes, announced after COMMIT (#1050).
      const deletedFacts: any[] = [];

      const deleted = await client.query(
        `DELETE FROM facts WHERE collection_uid = $1 RETURNING *`,
        [collectionUid],
      );
      const taxonomyChanged = taxonomyLhUids(deleted.rows);
      deletedFacts.push(...deleted.rows);

      const membership = await client.query(
        `DELETE FROM facts
         WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
           AND rel_type_uid IN (1227, 4730)
         RETURNING *`,
        [collectionUid],
      );
      deletedFacts.push(...membership.rows);

      // The collection entity itself (its classification fact)
      const classification = await client.query(
        `DELETE FROM facts
         WHERE lh_object_uid = $1 AND rel_type_uid = 1225
         RETURNING *`,
        [collectionUid],
      );
      deletedFacts.push(...classification.rows);

      // Commit the transaction
      await client.query("COMMIT");
      await this.cacheService.reconcile(taxonomyChanged);
      this.deletionEvents?.factsDeleted(deletedFacts);

      this.logger.log(
        `Successfully deleted collection ${collectionUid} and its ${deleted.rows.length} facts`,
      );

      return {
        success: true,
        deletedCollection: {
          uid: collectionUid,
          name: collectionName,
        },
        affectedFacts: {
          count: deleted.rows.length,
          action: "deleted",
        },
      };
    } catch (error) {
      // Rollback transaction on error
      await client.query("ROLLBACK");
      this.logger.error(`Error deleting collection ${collectionUid}:`, error);

      return {
        success: false,
        error:
          error.message || "Unknown error occurred during collection deletion",
      };
    } finally {
      // Always release the client
      client.release();
    }
  }

  /**
   * Returns the UIDs of all collections that are elements of the
   * "public fact collections" collection-of-collections.
   * Finds "public fact collections" by its classification (1225 → 1330)
   * then retrieves all element-of (1227) relationships pointing to it.
   */
  async getPublicCollectionUids(): Promise<number[]> {
    // Found by NAME: entity rename refuses this entity until #1077
    // (renameRefusal mirrors this predicate).
    const query = `
      WITH public_coll AS (
        SELECT lh_object_uid
        FROM facts
        WHERE lh_object_name = 'public fact collections'
          AND rel_type_uid = 1225
          AND rh_object_uid = 1330
        LIMIT 1
      )
      SELECT f.lh_object_uid
      FROM facts f
      JOIN public_coll pc ON f.rh_object_uid = pc.lh_object_uid
      WHERE f.rel_type_uid = 1227
    `;

    try {
      const result = await this.graphService.execQuery(query, []);
      if (!result || result.length === 0) {
        this.logger.warn(
          'No public collections found — "public fact collections" entity may not exist yet',
        );
        return [];
      }
      return result.map((row: any) => {
        const uid = row.lh_object_uid;
        return typeof uid === "string" ? parseInt(uid, 10) : uid;
      });
    } catch (error) {
      this.logger.error("Error fetching public collection UIDs:", error);
      return [];
    }
  }

  async getEntityType(uid: number) {
    if (uid === undefined) return undefined;
    if (uid === 730000) return "anything";

    const q = `
      SELECT rel_type_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid IN (1146, 1726, 1225)
      LIMIT 1
    `;
    const result = await this.graphService.execQuery(q, [uid]);

    if (!result || result.length === 0) {
      console.error("No entity type found for uid", uid);
      return undefined;
    }

    const rel_type_uid = result[0].rel_type_uid;

    if (!rel_type_uid) {
      console.error("No rel_type_uid found for uid", uid);
      console.log(result[0]);
      return undefined;
    }

    // Convert to number if it's a string
    const relTypeId =
      typeof rel_type_uid === "string" ? parseInt(rel_type_uid) : rel_type_uid;

    if (relTypeId === 1146) return "kind";
    if (relTypeId === 1726) return "qualification"; // which is a subtype of kind
    if (relTypeId === 1225) return "individual";

    return undefined;
  }
}
