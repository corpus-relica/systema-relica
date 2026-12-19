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
import { isNumberUid, type Fact, type Uid } from "@relica/types";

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

export const RENAME_COLLECTION_REFUSAL =
  "Collections are renamed through collection update, which also renames them on their facts";
export const RENAME_METHOD_REFUSAL =
  "Method definitions cannot be renamed yet: callers invoke them by name (#99)";
export const RENAME_SYSTEM_KIND_REFUSAL =
  "System kinds cannot be renamed yet: the platform finds them by name (#99)";

const SYSTEM_COLLECTIONS: readonly Uid[] = ["1049", "970178"];

@Injectable()
export class EntityRetrievalService {
  private readonly logger = new Logger(EntityRetrievalService.name);

  constructor(
    private readonly cacheService: CacheService,
    private readonly graphService: GraphServicePg,
    private readonly factService: FactService,
    @Optional() private readonly deletionEvents?: DeletionEventBus,
    @Optional() private readonly thingChanges?: ThingChangeBus,
  ) {}

  async getCollections(
    includeCounts: boolean = false,
    visibleCollections?: Uid[],
    callerScope?: DeleteScope,
  ) {
    const foo = await this.cacheService.allDescendantsOf("970178");
    foo.push("970178");
    this.logger.verbose("Getting collections");
    this.logger.verbose(foo);

    const publicUids = new Set(await this.getPublicCollectionUids());

    const result = [];
    for (const uid of foo) {
      const query = `SELECT * FROM facts WHERE rh_object_uid = $1 AND rel_type_uid = '1225'`;
      const rawResult = await this.graphService.execQuery<Fact>(query, [uid]);
      const individuals = rawResult;
      if (individuals.length > 0) {
        for (const f of individuals) {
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
            isPublic: publicUids.has(f.lh_object_uid),
          };
          if (callerScope) {
            collection.writable =
              classifyDeleteAccess(f.lh_object_uid, callerScope) === "allowed";
          }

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

  async getCollectionFactCount(collectionUid: Uid): Promise<number> {
    const query = `
      SELECT COUNT(*)::int as "factCount"
      FROM facts
      WHERE collection_uid = $1
    `;

    try {
      const result = await this.graphService.execQuery<{ factCount: number }>(
        query,
        [collectionUid],
      );
      if (result && result.length > 0 && result[0]) {
        return result[0].factCount || 0;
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

  async updateCollection(
    collectionUid: Uid,
    newName: string,
    newDescription: string | undefined,
    scope: DeleteScope | null,
  ): Promise<{
    success: boolean;
    collection?: {
      uid: Uid;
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

    const client = await this.graphService.getClient();

    try {
      await client.query("BEGIN");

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

      const updateFactsQuery = `
        UPDATE facts
        SET collection_name = $2
        WHERE collection_uid = $1
      `;

      const factsResult = await client.query(updateFactsQuery, [
        collectionUid,
        newName,
      ]);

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
      await client.query("ROLLBACK");
      this.logger.error(`Error updating collection ${collectionUid}:`, error);

      return {
        success: false,
        error:
          error.message || "Unknown error occurred during collection update",
      };
    } finally {
      client.release();
    }
  }

  async renameEntity(
    entityUid: Uid,
    newName: string,
    scope: DeleteScope | null,
  ): Promise<{
    success: boolean;
    entity_uid?: Uid;
    new_name?: string;
    updatedRowCount?: number;
    error?: string;
  }> {
    this.logger.log(`Renaming entity ${entityUid} -> "${newName}"`);

    const renameTargets: Array<{
      nameCol: string;
      uidCol: string;
      extraWhere?: string;
      withFamily?: boolean;
    }> = [
      {
        nameCol: "lh_object_name",
        uidCol: "lh_object_uid",
        extraWhere:
          "AND NOT (lh_object_uid = rh_object_uid AND rel_type_uid = ANY($3::text[]) AND NOT (rel_type_uid = '5523' AND rel_type_name = 'is symbolised by'))",
        withFamily: true,
      },
      {
        nameCol: "rh_object_name",
        uidCol: "rh_object_uid",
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

      const nameFamily = await coneOf(this.cacheService, NAME_FAMILY_UID);

      let updatedRowCount = 0;
      const changed = new Map<Uid, Record<string, string>>();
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
          const factUid = row.fact_uid;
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
      await client.query("ROLLBACK");
      this.logger.error(`Error renaming entity ${entityUid}:`, error);

      return {
        success: false,
        error: error.message || "Unknown error occurred during entity rename",
      };
    } finally {
      client.release();
    }
  }

  private async renameRefusal(
    client: { query: (sql: string, params?: any[]) => Promise<any> },
    definingRows: any[],
  ): Promise<string | null> {
    const isRow = (row: any, rel: Uid, rh: Uid, name: string) =>
      row.rel_type_uid === rel &&
      row.rh_object_uid === rh &&
      row.lh_object_name === name;
    if (
      definingRows.some(
        (row) =>
          isRow(row, "1146", METHOD_KIND_UID, "Relica method definition") ||
          isRow(row, "1146", "970178", "personal collection of facts") ||
          isRow(row, "1225", "1330", "public fact collections"),
      )
    ) {
      return RENAME_SYSTEM_KIND_REFUSAL;
    }

    const classifiers: Uid[] = definingRows
      .filter((row) => row.rel_type_uid === "1225")
      .map((row) => row.rh_object_uid);
    if (classifiers.length === 0) return null;

    const collectionKinds = new Set<Uid>([
      "970178",
      ...(await this.cacheService.allDescendantsOf("970178")),
    ]);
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

  async deleteCollection(
    collectionUid: Uid,
    scope: DeleteScope | null,
  ): Promise<{
    success: boolean;
    deletedCollection?: {
      uid: Uid;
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

    const client = await this.graphService.getClient();

    try {
      await client.query("BEGIN");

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

      const membershipRows = (
        await client.query(
          `SELECT fact_uid, collection_uid
           FROM facts
           WHERE (lh_object_uid = $1 OR rh_object_uid = $1)
             AND rel_type_uid IN ('1227', '4730')`,
          [collectionUid],
        )
      ).rows;

      if (
        [...classificationRows, ...membershipRows].some(
          (row) =>
            classifyDeleteAccess(row.collection_uid, scope) !== "allowed",
        )
      ) {
        throw new DeleteDeniedError();
      }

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

      const classification = await client.query(
        `DELETE FROM facts
         WHERE lh_object_uid = $1 AND rel_type_uid = '1225'
         RETURNING *`,
        [collectionUid],
      );
      deletedFacts.push(...classification.rows);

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
      await client.query("ROLLBACK");
      this.logger.error(`Error deleting collection ${collectionUid}:`, error);

      return {
        success: false,
        error:
          error.message || "Unknown error occurred during collection deletion",
      };
    } finally {
      client.release();
    }
  }

  private async mayDropOrEmpty(
    collectionUid: Uid,
    scope: DeleteScope | null,
  ): Promise<boolean> {
    if (scope === null) return true;
    if (!scope.visibleCollections.includes(collectionUid)) return false;
    if (isCallerDefault(scope, collectionUid)) return false;
    if (scope.isAdmin) return true;
    if (!scope.writableCollections.includes(collectionUid)) return false;
    const publicUids = await this.getPublicCollectionUids();
    return !publicUids.includes(collectionUid);
  }

  async getCollectionReferences(
    collectionUid: Uid,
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

  private async dropRefusal(
    collectionUid: Uid,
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

  private async cutOffRefusal(
    collectionUid: Uid,
    scope: DeleteScope | null,
    what: "drop" | "empty",
  ): Promise<Error | null> {
    const rows = await this.graphService.execQuery<
      Pick<Fact, "fact_uid" | "lh_object_uid" | "rel_type_uid">
    >(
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
        { removing: rows.map((row) => row.fact_uid), adding: [] },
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
    collectionUid: Uid,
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
              f.rh_object_name, COUNT(*) OVER ()::int AS total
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
        fact_uid: row.fact_uid,
        collection_uid: row.collection_uid == null ? null : row.collection_uid,
        lh_object_name: row.lh_object_name ?? null,
        rel_type_name: row.rel_type_name ?? null,
        rh_object_name: row.rh_object_name ?? null,
      })),
    };
  }

  async emptyCollection(
    collectionUid: Uid,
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

  async getPublicCollectionUids(): Promise<Uid[]> {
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
      const result = await this.graphService.execQuery<{
        lh_object_uid: Uid;
      }>(query, []);
      if (!result || result.length === 0) {
        this.logger.warn(
          'No public collections found — "public fact collections" entity may not exist yet',
        );
        return [];
      }
      return result.map((row) => row.lh_object_uid);
    } catch (error) {
      this.logger.error("Error fetching public collection UIDs:", error);
      return [];
    }
  }

  async getEntityType(uid: Uid) {
    if (uid === undefined) return undefined;
    if (uid === "730000") return "anything";
    if (isNumberUid(uid)) return "qualification";

    const q = `
      SELECT rel_type_uid
      FROM facts
      WHERE lh_object_uid = $1
        AND rel_type_uid IN ('1146', '1726', '1225')
      LIMIT 1
    `;
    const result = await this.graphService.execQuery<{ rel_type_uid: Uid }>(q, [
      uid,
    ]);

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

    if (rel_type_uid === "1146") return "kind";
    if (rel_type_uid === "1726") return "qualification";
    if (rel_type_uid === "1225") return "individual";

    return undefined;
  }
}
