import {
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from "@nestjs/websockets";
import { Logger, Injectable } from "@nestjs/common";
import { Socket } from "socket.io";
import {
  EntityActions,
  EntityEvents,
  EntitiesMetadataMessageSchema,
  EntityBatchResolveMessage,
  EntityCategoryMessage,
  EntityCollectionCreateMessage,
  EntityCollectionUpdateMessage,
  EntityCollectionDeleteMessage,
  EntityCollectionReferencesMessage,
  EntityCollectionEmptyMessage,
  EntityRenameMessage,
  EntityDeleteMessage,
  EntityBatchDeleteMessage,
} from "@relica/websocket-contracts";
import { isNumberUid, type Uid } from "@relica/types";
import { GellishBaseService } from "../../gellish-base/gellish-base.service";
import { EntityRetrievalService } from "../../entity-retrieval/entity-retrieval.service";
import { SubmissionService } from "../../submission/submission.service";
import { EntityService } from "../../entity/entity.service";
import {
  requireCallerScope,
  requireDeleteScope,
} from "../../fact/delete-access";

@Injectable()
export class EntityHandlers {
  private readonly logger = new Logger(EntityHandlers.name);

  constructor(
    private readonly gellishBaseService: GellishBaseService,
    private readonly entityRetrievalService: EntityRetrievalService,
    private readonly submissionService: SubmissionService,
    private readonly entityService: EntityService,
  ) {
    this.logger.log("EntityHandlers initialized");
  }

  async handleEntitiesMetadata(data: unknown) {
    const { uids, visibleCollections, withDepth } =
      EntitiesMetadataMessageSchema.parse(data);
    return this.gellishBaseService.getEntitiesMetadata(
      uids,
      visibleCollections,
      { depth: withDepth },
    );
  }

  @SubscribeMessage(EntityActions.BATCH_RESOLVE)
  async handleEntityBatchResolve(
    @MessageBody() data: EntityBatchResolveMessage,
    @ConnectedSocket() client: Socket,
  ) {
    this.logger.log(`🔍 Handling entity batch resolve for UIDs: ${data.uids}`);

    // Validate the request data
    if (!data.uids || !Array.isArray(data.uids)) {
      throw new Error("UIDs array is required");
    }

    if (data.uids.some((uid) => typeof uid !== "number" || isNaN(uid))) {
      throw new Error("All UIDs must be valid numbers");
    }

    const visibleCollections = data.visibleCollections || [];
    const result = await this.gellishBaseService.getEntities(
      data.uids,
      visibleCollections,
    );
    this.logger.log(
      `✅ Successfully resolved ${result ? result.length : 0} entities`,
    );

    return result;
  }

  @SubscribeMessage(EntityActions.CATEGORY_GET)
  async handleEntityCategoryGet(
    @MessageBody() data: EntityCategoryMessage,
    @ConnectedSocket() client: Socket,
  ) {
    if (!data.uid || typeof data.uid !== "number") {
      throw new Error("Valid UID is required");
    }

    const visibleCollections = data.visibleCollections || [];
    return await this.gellishBaseService.getCategory(
      data.uid,
      visibleCollections,
    );
  }

  @SubscribeMessage(EntityActions.TYPE_GET)
  async handleEntityTypeGet(
    @MessageBody() data: { uid: Uid | number },
    @ConnectedSocket() client: Socket,
  ) {
    console.log(`🔍 Getting entity type for UID: ${data.uid}`);

    // A number's UID is text ("#34E-1", #28); every other UID is still a
    // number here until Archivist moves to text UIDs (#30).
    if (!data.uid || (typeof data.uid !== "number" && !isNumberUid(data.uid))) {
      throw new Error("Valid UID is required");
    }

    const type = await this.entityRetrievalService.getEntityType(data.uid);
    return { type };
  }

  @SubscribeMessage(EntityActions.COLLECTIONS_GET)
  async handleEntityCollectionsGet(
    @MessageBody()
    data: {
      includeCounts?: boolean;
      visibleCollections?: number[];
      callerScope?: unknown;
    },
    @ConnectedSocket() client: Socket,
  ) {
    this.logger.log("🔍 Getting entity collections", {
      includeCounts: data?.includeCounts,
    });
    // Optional: when present it must be well-formed (#1102)
    const callerScope =
      data?.callerScope === undefined ? undefined : requireCallerScope(data);
    const collections = await this.entityRetrievalService.getCollections(
      data?.includeCounts,
      data?.visibleCollections,
      callerScope,
    );
    this.logger.log(
      `✅ Successfully retrieved ${collections.length} collections`,
    );
    return collections;
  }

  @SubscribeMessage(EntityActions.PUBLIC_COLLECTIONS_GET)
  async handlePublicCollectionsGet(
    @MessageBody() data: any,
    @ConnectedSocket() client: Socket,
  ) {
    this.logger.log("🔍 Getting public collection UIDs");
    const uids = await this.entityRetrievalService.getPublicCollectionUids();
    this.logger.log(`✅ Found ${uids.length} public collections`);
    return uids;
  }

  @SubscribeMessage(EntityActions.PERSONAL_COLLECTION_CREATE)
  async handlePersonalCollectionCreate(
    @MessageBody() data: { name: string; description?: string },
    @ConnectedSocket() client: Socket,
  ) {
    this.logger.log(`🔍 Creating personal collection: ${data.name}`);

    if (
      !data.name ||
      typeof data.name !== "string" ||
      data.name.trim().length === 0
    ) {
      throw new Error("Collection name is required");
    }

    const result = await this.submissionService.createPersonalCollection(
      data.name.trim(),
      data.description?.trim(),
    );

    if (!result.success) {
      throw new Error(result.message || "Failed to create personal collection");
    }

    this.logger.log(
      `✅ Created personal collection: ${result.collection.name} (UID: ${result.collection.uid})`,
    );
    return result.collection;
  }

  @SubscribeMessage(EntityActions.COLLECTION_CREATE)
  async handleEntityCollectionCreate(
    @MessageBody() data: EntityCollectionCreateMessage,
    @ConnectedSocket() client: Socket,
  ) {
    this.logger.log(`🔍 Creating collection: ${data.name}`);

    // Validate the request data
    if (
      !data.name ||
      typeof data.name !== "string" ||
      data.name.trim().length === 0
    ) {
      throw new Error(
        "Collection name is required and must be a non-empty string",
      );
    }

    if (data.description && typeof data.description !== "string") {
      throw new Error("Collection description must be a string if provided");
    }

    const result = await this.submissionService.createCollection(
      data.name.trim(),
      data.description?.trim() || undefined,
      typeof data.author === "string" ? data.author : undefined,
    );

    if (!result.success) {
      throw new Error(result.message || "Failed to create collection");
    }

    this.logger.log(
      `✅ Successfully created collection: ${result.collection.name} (UID: ${result.collection.uid})`,
    );

    return result.collection;
  }

  @SubscribeMessage(EntityActions.COLLECTION_UPDATE)
  async handleEntityCollectionUpdate(
    @MessageBody() data: EntityCollectionUpdateMessage,
    @ConnectedSocket() client: Socket,
  ) {
    this.logger.log(
      `🔍 Updating collection ${data.uid} with name: ${data.name}`,
    );

    const scope = requireCallerScope(data);

    // Validate the request data
    if (!data.uid || typeof data.uid !== "number") {
      throw new Error("Collection UID is required and must be a number");
    }

    if (
      !data.name ||
      typeof data.name !== "string" ||
      data.name.trim().length === 0
    ) {
      throw new Error(
        "Collection name is required and must be a non-empty string",
      );
    }

    if (data.description && typeof data.description !== "string") {
      throw new Error("Collection description must be a string if provided");
    }

    const result = await this.entityRetrievalService.updateCollection(
      data.uid,
      data.name.trim(),
      data.description?.trim() || undefined,
      scope,
    );

    if (!result.success) {
      throw new Error(result.error || "Failed to update collection");
    }

    this.logger.log(
      `✅ Successfully updated collection ${data.uid}: ${result.collection.updatedFactCount} facts updated`,
    );

    return {
      success: true,
      collection: result.collection,
      // TODO: Add settingsUpdated logic when settings integration is implemented
      settingsUpdated: false,
    };
  }

  // NOTE: no @SubscribeMessage here — entity routes are registered on
  // ArchivistGateway, which delegates to this handler. (The sibling handlers in
  // this file still carry inert @SubscribeMessage decorators; see the cleanup
  // follow-up issue.)
  async handleEntityRename(data: EntityRenameMessage, client: Socket) {
    this.logger.log(
      `🔍 Renaming entity ${data.entity_uid} -> "${data.new_name}"`,
    );

    // The caller description Portal builds from the session (#1074)
    const scope = requireCallerScope(data);

    // Validate the request data
    if (
      !data.entity_uid ||
      typeof data.entity_uid !== "number" ||
      !Number.isInteger(data.entity_uid) ||
      data.entity_uid <= 0
    ) {
      throw new Error("entity_uid is required and must be a positive integer");
    }

    if (
      !data.new_name ||
      typeof data.new_name !== "string" ||
      data.new_name.trim().length === 0
    ) {
      throw new Error("new_name is required and must be a non-empty string");
    }

    const result = await this.entityRetrievalService.renameEntity(
      data.entity_uid,
      data.new_name.trim(),
      scope,
    );

    if (!result.success) {
      throw new Error(result.error || "Failed to rename entity");
    }

    this.logger.log(
      `✅ Renamed entity ${data.entity_uid}: ${result.updatedRowCount} fact slots updated`,
    );

    return {
      success: true,
      entity_uid: result.entity_uid,
      new_name: result.new_name,
      updatedRowCount: result.updatedRowCount,
    };
  }

  @SubscribeMessage(EntityActions.COLLECTION_DELETE)
  async handleEntityCollectionDelete(
    @MessageBody() data: EntityCollectionDeleteMessage,
    @ConnectedSocket() client: Socket,
  ) {
    this.logger.log(`🔍 Deleting collection ${data.uid}`);

    // Validate the request data
    if (!data.uid || typeof data.uid !== "number") {
      throw new Error("Collection UID is required and must be a number");
    }

    const result = await this.entityRetrievalService.deleteCollection(
      data.uid,
      requireDeleteScope(data),
    );

    if (!result.success) {
      throw new Error(result.error || "Failed to delete collection");
    }

    this.logger.log(
      `✅ Successfully deleted collection ${data.uid}: ${result.affectedFacts.count} facts ${result.affectedFacts.action}`,
    );

    return {
      success: true,
      deletedCollection: result.deletedCollection,
      affectedFacts: result.affectedFacts,
    };
  }
  // What deleting a collection would leave dangling (#1288)
  async handleEntityCollectionReferences(
    data: EntityCollectionReferencesMessage,
    client: Socket,
  ) {
    if (!data?.uid || typeof data.uid !== "number") {
      throw new Error("Collection UID is required and must be a number");
    }
    return this.entityRetrievalService.getCollectionReferences(
      data.uid,
      requireCallerScope(data),
    );
  }

  // Delete a collection's facts, keep the collection (#1288)
  async handleEntityCollectionEmpty(
    data: EntityCollectionEmptyMessage,
    client: Socket,
  ) {
    if (!data?.uid || typeof data.uid !== "number") {
      throw new Error("Collection UID is required and must be a number");
    }
    return this.entityRetrievalService.emptyCollection(
      data.uid,
      requireCallerScope(data),
    );
  }

  // Delete handlers let errors propagate: the gateway's handleMessage turns a
  // throw into a failed response. Catching here would report a refused or
  // failed delete to Portal as a success (#1045).
  async handleEntityDelete(data: EntityDeleteMessage, client: Socket) {
    // EntityService announces the deletion after COMMIT (#1050).
    await this.entityService.deleteEntity(data.uid, requireDeleteScope(data));

    return {
      event: EntityEvents.DELETED,
      data: { uid: data.uid, success: true },
    };
  }

  async handleEntitiesDelete(data: EntityBatchDeleteMessage, client: Socket) {
    await this.entityService.deleteEntities(
      data.uids,
      requireDeleteScope(data),
    );

    return {
      event: "entities:deleted",
      data: { uids: data.uids, success: true },
    };
  }
}
