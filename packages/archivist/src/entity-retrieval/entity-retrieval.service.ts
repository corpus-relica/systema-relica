import { Injectable, Logger, Optional } from "@nestjs/common";
import {
  COLLECTION_REFERENCED_MESSAGE,
  CollectionEmptied,
  CollectionReferences,
  DELETE_DENIED_MESSAGE,
  DeleteScope,
  isCallerDefault,
  namedUpdateDeniedMessage,
  UPDATE_DENIED_MESSAGE,
} from "@relica/websocket-contracts";
import { isNumberUid, type Uid } from "@relica/types";

import { CacheService, taxonomyLhUids } from "../cache/cache.service";
import { GraphServicePg } from "../graph/graph.service.pg";
import { FactService } from "../fact/fact.service";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import { ThingChangeBus } from "../events/thing-change-bus.service";
import { classifyDeleteAccess, DeleteDeniedError } from "../fact/delete-access";
import { libraryDenial } from "../fact/library";
import { assertNoneCutOff, CutOffError } from "../fact/grounding";
import { METHOD_KIND_UID } from "../method-runtime/method-definition.constants";
import { coneOf, NAME_FAMILY_UID } from "../search/never-fuzzy";
import { byFactUid } from "../graph/uid-order";

/** Entity rename refusals (#1074); see `renameRefusal`. */
export const RENAME_COLLECTION_REFUSAL =
  "Collections are renamed through collection update, which also renames them on their facts";
export const RENAME_METHOD_REFUSAL =
  "Method definitions cannot be renamed yet: callers invoke them by name (#1077)";
export const RENAME_SYSTEM_KIND_REFUSAL =
  "System kinds cannot be renamed yet: the platform finds them by name (#1077)";

/** Facts about concepts, collection of facts: never renamed, dropped or emptied. */
const SYSTEM_COLLECTIONS = [1049, 970178];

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
   * Every collection also carries `isPublic` (#1312): the same for every
   * caller, so it is marked here rather than from Portal's session.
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

    const publicUids = new Set(
      (await this.getPublicCollectionUids()).map(Number),
    );

    const result = [];
    for (const uid of foo) {
      // Internal call: query classified instances unscoped to discover all collection entities.
      // Application-level filtering by visibleCollections happens below.
      const query = `SELECT * FROM facts WHERE rh_object_uid = $1 AND rel_type_uid = '1225'`;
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
            isPublic: publicUids.has(Number(f.lh_object_uid)),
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
   * - a caller may rename their own default collection and the collections
   *   they own (#1288), an admin any collection they can see: exactly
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
           WHERE lh_object_uid = $1 AND rel_type_uid = '1225'`,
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

      // Step 1: Update all referencing facts with new collection name
      const updateFactsQuery = `
        UPDATE facts
        SET collection_name = $2
        WHERE collection_uid = $1
      `;

      const factsResult = await client.query(updateFactsQuery, [
        collectionUid,
        newName,
      ]);

      // Step 2: Update collection entity (classification fact). Second, so
      // the rows it returns already carry the new collection_name when the
      // collection classifies itself (#1288), as announced below (#1377).
      const updateCollectionQuery = `
        UPDATE facts
        SET lh_object_name = $2,
            partial_definition = $3,
            full_definition = $3
        WHERE lh_object_uid = $1 AND rel_type_uid = '1225'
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

      const updatedFactCount = factsResult.rowCount || 0;

      // Commit the transaction
      await client.query("COMMIT");
      this.thingChanges?.collectionUpdated(
        collectionUid,
        newName,
        collectionResult.rows,
      );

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
   *   with no defining fact is refused. A defining fact the caller can't see
   *   gives the opaque UPDATE_DENIED_MESSAGE; when they can see every one,
   *   the denial names the collection in the way (#1340), and in a method
   *   call the library is read-only for everyone (`libraryDenial`);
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
      /** The pass is given the naming family as $3. */
      withFamily?: boolean;
    }> = [
      {
        nameCol: "lh_object_name",
        uidCol: "lh_object_uid",
        // A self-referential row of the 1980 naming family (synonym 1981,
        // abbreviation, code, noun and active forms, inverse phrase 1986, …,
        // #872/#1450) holds an ALIAS in lh_object_name, not the thing's name,
        // so it must survive a rename; its rh_object_name IS the name and is
        // updated by the rh pass. The exception is 5523 read "is symbolised
        // by" (the library's symbols): the name is on the left and the symbol
        // on the right. Mirrors nameTextOf (graph/queries.pg.ts).
        extraWhere:
          "AND NOT (lh_object_uid = rh_object_uid AND rel_type_uid = ANY($3::text[]) AND NOT (rel_type_uid = '5523' AND rel_type_name = 'is symbolised by'))",
        withFamily: true,
      },
      {
        nameCol: "rh_object_name",
        uidCol: "rh_object_uid",
        // A self 5523 row read "is symbolised by" holds the SYMBOL on the
        // right (#1450, nameTextOf's rule); the other reading, "is a symbol
        // for" (the Add Name form), holds the thing's name there.
        extraWhere:
          "AND NOT (lh_object_uid = rh_object_uid AND rel_type_uid = '5523' AND rel_type_name = 'is symbolised by')",
      },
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
                  collection_uid, collection_name
           FROM facts
           WHERE lh_object_uid = $1 AND rel_type_uid IN ('1146', '1225', '1726')`,
          [entityUid],
        )
      ).rows;

      if (scope !== null) {
        if (definingRows.length === 0) throw new Error(UPDATE_DENIED_MESSAGE);
        const access = definingRows.map((row) =>
          classifyDeleteAccess(row.collection_uid, scope),
        );
        if (access.includes("unseen")) throw new Error(UPDATE_DENIED_MESSAGE);
        const denied = definingRows.find((_, i) => access[i] === "forbidden");
        if (denied) {
          const subject = `"${denied.lh_object_name}"`;
          throw (
            libraryDenial(denied, scope, `The definition of ${subject}`) ??
            new Error(
              denied.collection_name
                ? namedUpdateDeniedMessage(subject, denied.collection_name)
                : UPDATE_DENIED_MESSAGE,
            )
          );
        }
      }

      const refusal = await this.renameRefusal(client, definingRows);
      if (refusal) throw new Error(refusal);

      // The naming family, from the same cache cone search and embeddings
      // read (a rename reads the cache, it writes none).
      const nameFamily = await coneOf(this.cacheService, NAME_FAMILY_UID);

      let updatedRowCount = 0;
      // Which name columns of which fact now hold the new name (#1377).
      const changed = new Map<number, Record<string, string>>();
      for (const { nameCol, uidCol, extraWhere, withFamily } of renameTargets) {
        const res = await client.query(
          `UPDATE facts
             SET ${nameCol} = $2, updated_at = CURRENT_TIMESTAMP
           WHERE ${uidCol} = $1 ${extraWhere ?? ""}
           RETURNING fact_uid`,
          withFamily ? [entityUid, newName, nameFamily] : [entityUid, newName],
        );
        updatedRowCount += res.rowCount || 0;
        for (const row of res.rows ?? []) {
          const factUid = Number(row.fact_uid);
          changed.set(factUid, { ...changed.get(factUid), [nameCol]: newName });
        }
      }

      await client.query("COMMIT");
      this.thingChanges?.entityRenamed(
        entityUid,
        newName,
        [...changed].map(([fact_uid, set]) => ({ fact_uid, set })),
      );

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
         WHERE lh_object_uid = ANY($1::text[])
           AND rel_type_uid = '1146' AND rh_object_uid = $2
         LIMIT 1`,
        [classifiers, METHOD_KIND_UID],
      )
    ).rows;
    return methodKinds.length > 0 ? RENAME_METHOD_REFUSAL : null;
  }

  /**
   * Delete a collection and every fact in it (#1061, owners since #1288).
   *
   * The rules live here, at the data (#1045); `scope` only describes the
   * caller. Portal builds it from the session, Shutter describes itself as an
   * admin that sees only the collection it tears down, and `null` means an
   * in-process internal caller (never accepted over the wire).
   *
   * - a system collection: refused (policy, not identity);
   * - who may: see `mayDropOrEmpty` (an owner their own non-default,
   *   non-public collection; an admin any collection they can see except
   *   their own default);
   * - when facts in other collections the caller can see use things defined
   *   only in this one, refused (COLLECTION_REFERENCED_MESSAGE): they would
   *   point at things that no longer exist (#1073 reverses #1288 D3, which
   *   let a confirm leave them);
   * - when it would cut any thing off from 730000 "anything", refused too
   *   (#1073), internal callers included; this also catches references the
   *   caller can't see, since the things they use would be left undefined;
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

    if (SYSTEM_COLLECTIONS.includes(collectionUid)) {
      return {
        success: false,
        error:
          "Cannot delete system collections. System collections are protected to maintain data integrity.",
      };
    }

    if (!(await this.mayDropOrEmpty(collectionUid, scope))) {
      return { success: false, error: DELETE_DENIED_MESSAGE };
    }

    const refusal = await this.dropRefusal(collectionUid, scope, "drop");
    if (refusal) return { success: false, error: refusal.message };

    // Start transaction for atomic deletion
    const client = await this.graphService.getClient();

    try {
      await client.query("BEGIN");

      // The collection's own classification, wherever it is stored
      const classificationRows = (
        await client.query(
          `SELECT fact_uid, lh_object_name AS name, collection_uid
           FROM facts
           WHERE lh_object_uid = $1 AND rel_type_uid = '1225'`,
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
             AND rel_type_uid IN ('1227', '4730')`,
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
           AND rel_type_uid IN ('1227', '4730')
         RETURNING *`,
        [collectionUid],
      );
      deletedFacts.push(...membership.rows);

      // The collection entity itself (its classification fact)
      const classification = await client.query(
        `DELETE FROM facts
         WHERE lh_object_uid = $1 AND rel_type_uid = '1225'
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
   * Who may drop or empty a collection (#1288): it must be visible to the
   * caller and not their own default; then an admin may, and a user may if
   * they own it (it is in their writable collections) and it isn't public,
   * since others may rely on a public collection. `null` = internal caller.
   */
  private async mayDropOrEmpty(
    collectionUid: number,
    scope: DeleteScope | null,
  ): Promise<boolean> {
    if (scope === null) return true;
    if (!scope.visibleCollections.includes(collectionUid)) return false;
    if (isCallerDefault(scope, collectionUid)) return false;
    if (scope.isAdmin) return true;
    if (!scope.writableCollections.includes(collectionUid)) return false;
    const publicUids = (await this.getPublicCollectionUids()).map(Number);
    return !publicUids.includes(collectionUid);
  }

  /**
   * What deleting a collection would leave dangling (#1288): facts in OTHER
   * collections that use a thing defined only in this one (every 1146/1225/
   * 1726 fact with it on the left sits here), on any side, as relation, role
   * or unit. Only facts the caller can see count (their collections and
   * global facts); the collection's own classification and memberships,
   * which the delete removes, don't. Same access rule as the delete, except
   * that it may be asked of one's own default. `refusal` is set when the
   * delete would be refused (#1073): for these references, else for cutting
   * things off from the root.
   */
  async getCollectionReferences(
    collectionUid: number,
    scope: DeleteScope,
  ): Promise<CollectionReferences> {
    const visible = scope.visibleCollections.includes(collectionUid);
    if (
      !visible ||
      !(scope.isAdmin || scope.writableCollections.includes(collectionUid))
    ) {
      throw new Error(DELETE_DENIED_MESSAGE);
    }
    const references = await this.collectionReferencesOf(collectionUid, scope);
    const refusal = references.count
      ? new Error(COLLECTION_REFERENCED_MESSAGE)
      : await this.cutOffRefusal(collectionUid, scope, "drop");
    return refusal ? { ...references, refusal: refusal.message } : references;
  }

  /**
   * Why a drop or an empty is refused, beyond who may (#1073): facts the
   * caller can see that would point at things no longer existing
   * (COLLECTION_REFERENCED_MESSAGE; an internal caller skips this, the
   * cut-off check covers it), then anything it would cut off from the root.
   */
  private async dropRefusal(
    collectionUid: number,
    scope: DeleteScope | null,
    what: "drop" | "empty",
  ): Promise<Error | null> {
    if (scope !== null) {
      const references = await this.collectionReferencesOf(
        collectionUid,
        scope,
      );
      if (references.count > 0) return new Error(COLLECTION_REFERENCED_MESSAGE);
    }
    return this.cutOffRefusal(collectionUid, scope, what);
  }

  /**
   * Why dropping or emptying the collection is refused for cutting things
   * off from 730000 "anything" (#1073): a CutOffError naming what the caller
   * can see, the opaque
   * DeleteDeniedError when one of them is hidden, or null. The facts judged
   * are the ones the drop or empty deletes (see their statements).
   */
  private async cutOffRefusal(
    collectionUid: number,
    scope: DeleteScope | null,
    what: "drop" | "empty",
  ): Promise<Error | null> {
    const rows = await this.graphService.execQuery(
      what === "drop"
        ? `SELECT fact_uid, lh_object_uid, rel_type_uid FROM facts
            WHERE collection_uid = $1
               OR ((lh_object_uid = $1 OR rh_object_uid = $1)
                   AND rel_type_uid IN ('1227', '4730'))
               OR (lh_object_uid = $1 AND rel_type_uid = '1225')`
        : `SELECT fact_uid, lh_object_uid, rel_type_uid FROM facts
            WHERE collection_uid = $1
              AND NOT (rel_type_uid = '1225' AND lh_object_uid = $1)
              AND NOT (rel_type_uid IN ('1227', '4730')
                       AND (lh_object_uid = $1 OR rh_object_uid = $1))`,
      [collectionUid],
    );
    try {
      await assertNoneCutOff(
        (sql, params) => this.graphService.execQuery(sql, params),
        rows,
        { removing: rows.map((row) => Number(row.fact_uid)), adding: [] },
        scope,
        () => new DeleteDeniedError(),
      );
      return null;
    } catch (error) {
      if (error instanceof CutOffError || error instanceof DeleteDeniedError) {
        return error;
      }
      throw error;
    }
  }

  private async collectionReferencesOf(
    collectionUid: number,
    scope: DeleteScope,
  ): Promise<CollectionReferences> {
    const rows = await this.graphService.execQuery(
      `WITH defined_here AS (
         SELECT DISTINCT lh_object_uid AS uid FROM facts
          WHERE collection_uid = $1 AND rel_type_uid IN ('1146', '1225', '1726')
       ), only_here AS (
         SELECT d.uid FROM defined_here d
          WHERE NOT EXISTS (
            SELECT 1 FROM facts o
             WHERE o.lh_object_uid = d.uid
               AND o.rel_type_uid IN ('1146', '1225', '1726')
               AND o.collection_uid IS DISTINCT FROM $1)
       )
       SELECT f.fact_uid, f.collection_uid, f.lh_object_name, f.rel_type_name,
              f.rh_object_name, COUNT(*) OVER () AS total
         FROM facts f
        WHERE f.collection_uid IS DISTINCT FROM $1
          AND (f.collection_uid IS NULL
               OR f.collection_uid = ANY($2::text[]))
          AND NOT (f.rel_type_uid IN ('1227', '4730')
                   AND (f.lh_object_uid = $1 OR f.rh_object_uid = $1))
          AND NOT (f.rel_type_uid = '1225' AND f.lh_object_uid = $1)
          AND (f.lh_object_uid IN (SELECT uid FROM only_here)
               OR f.rh_object_uid IN (SELECT uid FROM only_here)
               OR f.rel_type_uid IN (SELECT uid FROM only_here)
               OR f.lh_role_uid IN (SELECT uid FROM only_here)
               OR f.rh_role_uid IN (SELECT uid FROM only_here)
               OR f.uom_uid IN (SELECT uid FROM only_here))
        ORDER BY ${byFactUid("f.fact_uid")}
        LIMIT 10`,
      [collectionUid, scope.visibleCollections],
    );
    return {
      uid: collectionUid,
      count: rows.length ? Number(rows[0].total) : 0,
      examples: rows.map((row: any) => ({
        fact_uid: Number(row.fact_uid),
        collection_uid:
          row.collection_uid == null ? null : Number(row.collection_uid),
        lh_object_name: row.lh_object_name ?? null,
        rel_type_name: row.rel_type_name ?? null,
        rh_object_name: row.rh_object_name ?? null,
      })),
    };
  }

  /**
   * Delete every fact in a collection but keep the collection: its
   * classification and memberships stay (#1288). Who may: as for a delete
   * (`mayDropOrEmpty`), so never one's own default, which also holds the
   * account's person (#1019). Like a delete, it is refused when facts in
   * other collections use things defined only in this one (#1314), or when
   * it would cut a thing off from 730000 "anything" (#1073). Caches,
   * deletion events and embeddings follow as for any delete.
   */
  async emptyCollection(
    collectionUid: number,
    scope: DeleteScope | null,
  ): Promise<CollectionEmptied> {
    if (SYSTEM_COLLECTIONS.includes(collectionUid)) {
      throw new Error("Cannot empty system collections");
    }
    if (!(await this.mayDropOrEmpty(collectionUid, scope))) {
      throw new DeleteDeniedError();
    }
    const refusal = await this.dropRefusal(collectionUid, scope, "empty");
    if (refusal) throw refusal;

    const client = await this.graphService.getClient();
    try {
      await client.query("BEGIN");
      const classification = (
        await client.query(
          `SELECT lh_object_name AS name FROM facts
            WHERE lh_object_uid = $1 AND rel_type_uid = '1225' LIMIT 1`,
          [collectionUid],
        )
      ).rows;
      if (classification.length === 0) {
        throw new Error(`Collection not found for UID ${collectionUid}`);
      }
      const deleted = await client.query(
        `DELETE FROM facts
          WHERE collection_uid = $1
            AND NOT (rel_type_uid = '1225' AND lh_object_uid = $1)
            AND NOT (rel_type_uid IN ('1227', '4730')
                     AND (lh_object_uid = $1 OR rh_object_uid = $1))
          RETURNING *`,
        [collectionUid],
      );
      await client.query("COMMIT");
      await this.cacheService.reconcile(taxonomyLhUids(deleted.rows));
      this.deletionEvents?.factsDeleted(deleted.rows);
      this.logger.log(
        `Emptied collection ${collectionUid}: ${deleted.rows.length} facts deleted`,
      );
      return {
        uid: collectionUid,
        name: classification[0].name,
        deletedFactCount: deleted.rows.length,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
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
          AND rel_type_uid = '1225'
          AND rh_object_uid = '1330'
        LIMIT 1
      )
      SELECT f.lh_object_uid
      FROM facts f
      JOIN public_coll pc ON f.rh_object_uid = pc.lh_object_uid
      WHERE f.rel_type_uid = '1227'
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

  async getEntityType(uid: Uid | number) {
    if (uid === undefined) return undefined;
    if (uid === 730000) return "anything";
    // A `#` UID is a number, and a number is a value, whether or not a fact
    // about it is stored yet (#28, MDR-003): nothing to look up.
    if (typeof uid === "string" && isNumberUid(uid)) return "qualification";
    // Every other UID is still a number here until #30.
    const stored = uid as number;

    const q = `
      SELECT rel_type_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid IN ('1146', '1726', '1225')
      LIMIT 1
    `;
    const result = await this.graphService.execQuery(q, [stored]);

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
