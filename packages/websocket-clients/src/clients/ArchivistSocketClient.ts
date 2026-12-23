import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BaseWebSocketClient } from "./BaseWebSocketClient";
import {
  FactActions,
  FactEvents,
  EntityEvents,
  SearchActions,
  EntityActions,
  DefinitionActions,
  KindActions,
  EntitiesMetadataMessageSchema,
  EntitiesMetadataResultSchema,
  EntitiesMetadataResult,
  QueryActions,
  UIDActions,
  TaxonomyActions,
  StatsActions,
  ReconcileActions,
  type ReconcileListPayload,
  type ReconcileAttachPayload,
  type CutOffList,
  type AttachPreview,
  type AttachResult,
  LibraryEditActions,
  type LibraryEditPreviewPayload,
  type LibraryEditCommitPayload,
  type LibraryEditPreview,
  type LibraryEditResult,
  type StatsGetPayload,
  type StatsRunSweepPayload,
  type StatsSnapshot,
  type StatsSweepResult,
  TaxonomyReconcileSummary,
  TaxonomyRebuildStatus,
  EmbeddingActions,
  EmbeddingBackfillPayload,
  EmbeddingBackfillStatus,
  ValidationActions,
  SpecializationActions,
  LineageActions,
  PullActions,
  PushActions,
  MethodActions,
  DeleteScope,
  CollectionReferences,
  CollectionEmptied,
  SearchFilter,
  HybridSearchInput,
  HybridSearchResult,
  ResolveInput,
  ResolveResult,
  SuggestSupertypeInput,
  SuggestSupertypeResult,
  FactValidateBatchResult,
  MethodDryRunScriptPayload,
  MethodDryRunScriptResult,
  MethodCommitScriptPayload,
  MethodCommitScriptResult,
  SCRIPT_COMMIT_UNCERTAIN_MESSAGE,
  MethodDefineInput,
  MethodUpdateInput,
  MethodAuthorPreview,
  MethodAuthorResult,
  METHOD_AUTHOR_UNCERTAIN_MESSAGE,
} from "@relica/websocket-contracts";
import { tempUid, type Uid } from "@relica/types";

export const DRY_RUN_TIMEOUT_MS = 120_000;

export interface MethodCaller {
  author: string;
  authorUid?: Uid | null;
}

const callerFields = (caller?: MethodCaller) =>
  caller ? { author: caller.author, authorUid: caller.authorUid ?? null } : {};

@Injectable()
export class ArchivistSocketClient extends BaseWebSocketClient {
  constructor(configService: ConfigService) {
    super(configService, "archivist", 3000);
  }

  protected setupServiceSpecificEventHandlers(): void {
    if (!this.socket) return;

    this.socket.on("fact:deleted", (eventData) => {
      this.emitToHandlers("fact:deleted", eventData);
    });

    this.socket.on(EntityEvents.DELETED, (eventData) => {
      this.emitToHandlers(EntityEvents.DELETED, eventData);
    });

    for (const event of [
      FactEvents.UPDATED,
      FactEvents.RESYNCED,
      EntityEvents.RENAMED,
      EntityEvents.COLLECTION_UPDATED,
    ]) {
      this.socket.on(event, (eventData) =>
        this.emitToHandlers(event, eventData),
      );
    }
  }

  async createFact(fact: any): Promise<any> {
    return this.sendRequestMessage(FactActions.CREATE, fact);
  }

  async getFact(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET, payload);
  }

  async getFacts(factUIDs: Uid[], visibleCollections: Uid[]): Promise<any> {
    const promises = factUIDs.map((uid) =>
      this.getFact(uid, visibleCollections),
    );
    return Promise.all(promises);
  }

  /** Changes a stored fact, if the caller may. */
  async updateFact(fact: any, callerScope: DeleteScope): Promise<any> {
    return this.sendRequestMessage(FactActions.UPDATE, {
      ...fact,
      callerScope,
    });
  }

  /** Deletes a fact, if the caller may. */
  async deleteFact(fact_uid: Uid, deleteScope: DeleteScope): Promise<any> {
    const payload = { fact_uid, deleteScope };
    return this.sendRequestMessage(FactActions.DELETE, payload);
  }

  async getSubtypes(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_SUBTYPES, payload);
  }

  async getSubtypesCone(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, includeSubtypes: true, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_SUBTYPES_CONE, payload);
  }

  async getSupertypes(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_SUPERTYPES, payload);
  }

  async getSpecializationHierarchy(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      SpecializationActions.SPECIALIZATION_HIERARCHY_GET,
      payload,
    );
  }

  async getSpecializationFact(
    userId: number,
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { uid, userId, visibleCollections };
    return this.sendRequestMessage(
      SpecializationActions.SPECIALIZATION_FACT_GET,
      payload,
    );
  }

  async getQualificationFact(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_QUALIFICATION_FACT, payload);
  }

  async getQualifications(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_QUALIFICATIONS, payload);
  }

  async getClassified(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_CLASSIFIED, payload);
  }

  async getClassifiedRecursive(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { uid, recursive: true, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_CLASSIFIED, payload);
  }

  async getClassificationFact(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      FactActions.GET_CLASSIFICATION_FACT,
      payload,
    );
  }

  async getDefinitiveFacts(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_DEFINITIVE, payload);
  }

  async getDefinitiveFactsBatch(
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_DEFINITIVE_BATCH, payload);
  }

  async getFactsRelatingEntities(
    uid1: Uid,
    uid2: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = {
      uid1,
      uid2,
      visibleCollections,
    };
    return this.sendRequestMessage(
      FactActions.GET_FACTS_RELATING_ENTITIES,
      payload,
    );
  }

  /** Makes a kind under a supertype, as a global fact, if the caller may. */
  async createKind(
    parentUID: Uid,
    parentName: string,
    name: string,
    definition: string,
    callerScope: DeleteScope,
  ): Promise<any> {
    const payload = {
      lh_object_uid: tempUid(1),
      rh_object_uid: parentUID,
      rel_type_uid: "1146",
      lh_object_name: name,
      rh_object_name: parentName,
      rel_type_name: "is a specialization of",
      full_definition: definition,
      callerScope,
    };
    return this.sendRequestMessage(FactActions.CREATE, payload);
  }

  /**
   * Makes a thing of a kind, if the caller may; a null collection makes its
   * fact global.
   */
  async createIndividual(
    kindUID: Uid,
    kindName: string,
    name: string,
    definition: string,
    collectionUid: Uid | null,
    callerScope: DeleteScope,
  ): Promise<any> {
    const payload: Record<string, unknown> = {
      lh_object_uid: tempUid(1),
      rh_object_uid: kindUID,
      rel_type_uid: "1225",
      lh_object_name: name,
      rh_object_name: kindName,
      rel_type_name: "is classified as a",
      full_definition: definition,
      partial_definition: definition,
      collection_uid: collectionUid,
      callerScope,
    };
    return this.sendRequestMessage(FactActions.CREATE, payload);
  }

  async getEntity(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_DEFINITIVE, payload);
  }

  async getCategory(uid: Uid, visibleCollections?: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(EntityActions.CATEGORY_GET, payload);
  }

  /**
   * Answers each thing's nature and category; with `depth`, also how deep it
   * stands below its category root.
   */
  async getEntitiesMetadata(
    uids: Uid[],
    visibleCollections: Uid[],
    { depth = false }: { depth?: boolean } = {},
  ): Promise<EntitiesMetadataResult> {
    const payload = EntitiesMetadataMessageSchema.parse({
      uids,
      visibleCollections,
      ...(depth && { withDepth: true }),
    });
    const result = await this.sendRequestMessage(
      EntityActions.METADATA_GET,
      payload,
    );
    return EntitiesMetadataResultSchema.parse(result);
  }

  async getEntityType(uid: Uid): Promise<any> {
    const payload = { uid };
    return this.sendRequestMessage(EntityActions.TYPE_GET, payload);
  }

  async getEntityCategory(uid: Uid, visibleCollections?: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(EntityActions.CATEGORY_GET, payload);
  }

  async deleteEntity(uid: Uid, deleteScope: DeleteScope): Promise<any> {
    const payload = { uid, deleteScope };
    return this.sendRequestMessage(EntityActions.DELETE, payload);
  }

  async deleteEntities(uids: Uid[], deleteScope: DeleteScope): Promise<any> {
    const payload = { uids, deleteScope };
    return this.sendRequestMessage(EntityActions.DELETE_BATCH, payload);
  }

  async resolveUIDs(uids: Uid[], visibleCollections?: Uid[]): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(EntityActions.BATCH_RESOLVE, payload);
  }

  async getEntityCollections(
    includeCounts: boolean = true,
    visibleCollections: Uid[],
    callerScope?: DeleteScope,
  ): Promise<any> {
    const payload = { includeCounts, visibleCollections, callerScope };
    return this.sendRequestMessage(EntityActions.COLLECTIONS_GET, payload);
  }

  async getPublicCollectionUids(): Promise<Uid[]> {
    return this.sendRequestMessage(EntityActions.PUBLIC_COLLECTIONS_GET, {});
  }

  /**
   * Makes a private collection. It has no owner until one is recorded in
   * Shutter.
   */
  async createCollection(collectionData: {
    name: string;
    description?: string;
    author?: string;
  }): Promise<any> {
    return this.sendRequestMessage(
      EntityActions.COLLECTION_CREATE,
      collectionData,
    );
  }

  async createPersonalCollection(data: {
    name: string;
    description?: string;
  }): Promise<any> {
    return this.sendRequestMessage(
      EntityActions.PERSONAL_COLLECTION_CREATE,
      data,
    );
  }

  async allocateUIDs(count: number): Promise<Uid[]> {
    const result = await this.sendRequestMessage(UIDActions.BATCH, { count });
    return result as Uid[];
  }

  async calibrateTempUIDCounters(): Promise<any> {
    return this.sendRequestMessage(UIDActions.CALIBRATE_COUNTERS, {});
  }

  async reconcileTaxonomyCache(uids: Uid[]): Promise<TaxonomyReconcileSummary> {
    return this.sendRequestMessage(TaxonomyActions.RECONCILE, { uids });
  }

  /** Starts a full rebuild, or reports the one running; poll the status. */
  async startTaxonomyRebuild(): Promise<TaxonomyRebuildStatus> {
    return this.sendRequestMessage(TaxonomyActions.REBUILD_START, {});
  }

  async getTaxonomyRebuildStatus(): Promise<TaxonomyRebuildStatus> {
    return this.sendRequestMessage(TaxonomyActions.REBUILD_STATUS, {});
  }

  /** Starts a backfill, or reports the one running; poll the status. */
  async startEmbeddingBackfill(
    payload: EmbeddingBackfillPayload = {},
  ): Promise<EmbeddingBackfillStatus> {
    return this.sendRequestMessage(EmbeddingActions.BACKFILL_START, payload);
  }

  async getEmbeddingBackfillStatus(): Promise<EmbeddingBackfillStatus> {
    return this.sendRequestMessage(EmbeddingActions.BACKFILL_STATUS, {});
  }

  /**
   * Answers the dashboard's numbers. Refuses at once when Archivist isn't
   * connected.
   */
  async getStats(payload: StatsGetPayload): Promise<StatsSnapshot> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(StatsActions.GET, payload);
  }

  /**
   * Runs one of the dashboard's sweeps. Refuses at once when Archivist isn't
   * connected.
   */
  async runStatsSweep(
    payload: StatsRunSweepPayload,
  ): Promise<StatsSweepResult> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(StatsActions.RUN_SWEEP, payload);
  }

  /**
   * Lists what doesn't reach "anything", as far as the caller can see. Refuses
   * at once when Archivist isn't connected.
   */
  async listCutOff(payload: ReconcileListPayload): Promise<CutOffList> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(ReconcileActions.LIST_CUT_OFF, payload);
  }

  /**
   * Answers what re-attaching a cut-off thing would write, writing nothing.
   * Refuses at once when Archivist isn't connected.
   */
  async previewAttach(payload: ReconcileAttachPayload): Promise<AttachPreview> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(ReconcileActions.PREVIEW_ATTACH, payload);
  }

  /**
   * Re-attaches a cut-off thing, if the caller may. Refuses at once when
   * Archivist isn't connected.
   */
  async attachCutOff(payload: ReconcileAttachPayload): Promise<AttachResult> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(ReconcileActions.ATTACH, payload);
  }

  /**
   * Answers what a library edit would change, writing nothing. Refuses at once
   * when Archivist isn't connected.
   */
  async previewLibraryEdit(
    payload: LibraryEditPreviewPayload,
  ): Promise<LibraryEditPreview> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(
      LibraryEditActions.PREVIEW_EDIT,
      payload,
      DRY_RUN_TIMEOUT_MS,
    );
  }

  /**
   * Makes a library edit that was previewed, with that preview's key. Refuses
   * at once when Archivist isn't connected. With no answer in time the outcome
   * is `uncertain`.
   */
  async commitLibraryEdit(
    payload: LibraryEditCommitPayload,
  ): Promise<LibraryEditResult> {
    if (!this.isConnected()) {
      throw new Error(
        "Archivist isn't connected; nothing was written. Try again.",
      );
    }
    try {
      return await this.sendRequestMessage(
        LibraryEditActions.COMMIT_EDIT,
        payload,
        DRY_RUN_TIMEOUT_MS,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("Request timeout")
      ) {
        return {
          outcome: "uncertain",
          message:
            "Archivist didn't answer in time, so the edit may or may not have been written. Look at the thing before trying again.",
        };
      }
      throw error;
    }
  }

  /** Renames or redescribes a collection, if the caller may. */
  async updateCollection(
    collectionData: { uid: Uid; name: string; description?: string },
    callerScope: DeleteScope,
  ): Promise<any> {
    const { uid, name, description } = collectionData;
    return this.sendRequestMessage(EntityActions.COLLECTION_UPDATE, {
      uid,
      name,
      description,
      callerScope,
    });
  }

  /** Deletes a collection and all its facts, if the caller may. */
  async deleteCollection(uid: Uid, deleteScope: DeleteScope): Promise<any> {
    const payload = { uid, deleteScope };
    return this.sendRequestMessage(EntityActions.COLLECTION_DELETE, payload);
  }

  /**
   * Lists the facts elsewhere that use things defined only in this collection.
   */
  async getCollectionReferences(
    uid: Uid,
    callerScope: DeleteScope,
  ): Promise<CollectionReferences> {
    return this.sendRequestMessage(EntityActions.COLLECTION_REFERENCES, {
      uid,
      callerScope,
    });
  }

  /**
   * Deletes a collection's facts and keeps the collection, if the caller may.
   */
  async emptyCollection(
    uid: Uid,
    callerScope: DeleteScope,
  ): Promise<CollectionEmptied> {
    return this.sendRequestMessage(EntityActions.COLLECTION_EMPTY, {
      uid,
      callerScope,
    });
  }

  /** Renames a thing everywhere it is named, if the caller may. */
  async renameEntity(
    entityUid: Uid,
    newName: string,
    callerScope: DeleteScope,
  ): Promise<any> {
    return this.sendRequestMessage(EntityActions.RENAME, {
      entity_uid: entityUid,
      new_name: newName,
      callerScope,
    });
  }

  /**
   * Lists the names of a relation, its forward ones first, then its inverse
   * phrases, from every collection.
   */
  async getRelationNames(
    uid: Uid,
  ): Promise<{ forms: { label: string; isInverse: boolean }[] }> {
    return this.sendRequestMessage(FactActions.GET_RELATION_NAMES, { uid });
  }

  async getKinds(): Promise<any> {
    const payload = {};
    return this.sendRequestMessage(KindActions.LIST, payload);
  }

  async getKindsList(
    sortField: string = "lh_object_name",
    sortOrder: string = "ASC",
    skip: number = 0,
    pageSize: number = 10,
    filters: any = {},
    visibleCollections?: Uid[],
  ): Promise<any> {
    const payload = {
      filters: {
        sort: [sortField, sortOrder],
        range: [skip, pageSize],
        filter: filters,
      },
      visibleCollections,
    };
    return this.sendRequestMessage(KindActions.LIST, payload);
  }

  async searchText(
    query: string,
    visibleCollections: Uid[],
    collectionUID?: Uid,
    limit?: number,
    page?: number,
    searchFilter?: SearchFilter,
  ): Promise<any> {
    const payload = {
      searchTerm: query,
      collectionUID,
      page: page || 1,
      pageSize: limit || 20,
      filter: searchFilter,
      visibleCollections,
    };
    return this.sendRequestMessage(SearchActions.GENERAL, payload);
  }

  /**
   * Finds things by name or meaning in the caller's collections, one hit per
   * thing, best first.
   */
  async searchHybrid(
    input: HybridSearchInput,
    visibleCollections: Uid[],
  ): Promise<HybridSearchResult> {
    return this.sendRequestMessage(SearchActions.HYBRID, {
      ...input,
      visibleCollections,
    });
  }

  /**
   * Answers which existing thing each mention means, in the caller's
   * collections, with the candidates and their evidence.
   * @throws if an `under` or related UID is one the caller can't see
   */
  async resolve(
    input: ResolveInput,
    visibleCollections: Uid[],
  ): Promise<ResolveResult> {
    return this.sendRequestMessage(SearchActions.RESOLVE, {
      ...input,
      visibleCollections,
    });
  }

  /**
   * Answers which existing kinds each new concept is a kind of, in the
   * caller's collections. With NOUS away the candidates still come back, every
   * status `review`.
   */
  async suggestSupertype(
    input: SuggestSupertypeInput,
    visibleCollections: Uid[],
  ): Promise<SuggestSupertypeResult> {
    return this.sendRequestMessage(SearchActions.SUGGEST_SUPERTYPE, {
      ...input,
      visibleCollections,
    });
  }

  async textSearch(
    searchTerm: string,
    visibleCollections: Uid[],
    exactMatch?: boolean,
  ): Promise<any> {
    const payload = {
      searchTerm: searchTerm,
      filter: { exactMatch: exactMatch },
      visibleCollections,
    };
    return this.sendRequestMessage(SearchActions.GENERAL, payload);
  }

  async textSearchExact(
    searchTerm: string,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = {
      searchTerm: searchTerm,
      filter: { exactMatch: true },
      visibleCollections,
    };
    return this.sendRequestMessage(SearchActions.GENERAL, payload);
  }

  async searchUid(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(SearchActions.UID, payload);
  }

  async uidSearch(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    return this.searchUid(uid, visibleCollections);
  }

  async submitFact(factData: any): Promise<any> {
    return this.sendRequestMessage(FactActions.SUBMIT_FACT, factData);
  }

  async submitDefinition(
    fact_uid: Uid,
    partial_definition: string,
    full_definition: string,
  ): Promise<any> {
    const payload = {
      uid: fact_uid,
      definition: {
        partial_definition,
        full_definition,
      },
    };
    return this.sendRequestMessage(DefinitionActions.UPDATE, payload);
  }

  /**
   * Answers whether one new fact would be accepted from a caller who sees these
   * collections, writing nothing.
   */
  async validateFact(factData: any, visibleCollections: Uid[]): Promise<any> {
    return this.sendRequestMessage(FactActions.VALIDATE, {
      ...factData,
      visibleCollections,
    });
  }

  async submitFactBatch(batchData: any): Promise<any> {
    return this.sendRequestMessage(FactActions.SUBMIT_BATCH, batchData);
  }

  /**
   * Answers what submitFactBatch would say about these facts, writing nothing.
   * A rejection resolves as `{ valid: false, … }`. `visibleCollections` are the
   * caller's.
   */
  async validateFactBatch(
    facts: any[],
    visibleCollections: Uid[],
  ): Promise<FactValidateBatchResult> {
    return this.sendRequestMessage(FactActions.VALIDATE_BATCH, {
      facts,
      visibleCollections,
    });
  }

  async getAllRelated(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_ALL_RELATED, payload);
  }

  /**
   * Answers a page of a relation's facts, with or without those of its
   * subtypes, in the caller's collections.
   */
  async getFactInstancesOfRelation(
    relTypeUid: Uid,
    visibleCollections: Uid[],
    options: { includeCone?: boolean; page?: number; pageSize?: number } = {},
  ): Promise<any> {
    const payload = {
      uid: relTypeUid,
      visibleCollections,
      includeCone: options.includeCone,
      page: options.page,
      pageSize: options.pageSize,
    };
    return this.sendRequestMessage(FactActions.GET_FACT_INSTANCES, payload);
  }

  async getRecursiveRelations(
    entityUid: Uid,
    relTypeUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const scopedCollections = visibleCollections ?? [];
    const payload = {
      query: `recursive:${entityUid}:${relTypeUid}`,
      visibleCollections: scopedCollections,
      filterOptions: { collections: scopedCollections },
    };
    return this.sendRequestMessage(QueryActions.EXECUTE, payload);
  }

  async getRecursiveRelationsTo(
    entityUid: Uid,
    relTypeUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const scopedCollections = visibleCollections ?? [];
    const payload = {
      query: `recursiveTo:${entityUid}:${relTypeUid}`,
      visibleCollections: scopedCollections,
      filterOptions: { collections: scopedCollections },
    };
    return this.sendRequestMessage(QueryActions.EXECUTE, payload);
  }

  /**
   * Answers the roles a relation requires of its two sides, its own or
   * inherited. They are read from every collection, whatever is passed.
   */
  async getRequiredRoles(
    relTypeUid: Uid,
    _visibleCollections?: Uid[],
  ): Promise<any> {
    return this.sendRequestMessage(FactActions.GET_REQUIRED_ROLES, {
      uid: relTypeUid,
    });
  }

  /**
   * Answers the kinds that can play a role, nearest grant first, from grants
   * in the caller's collections: the player on the left, the granting level on
   * the right.
   */
  async getPossibleRolePlayers(
    roleUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    return this.sendRequestMessage(FactActions.GET_POSSIBLE_ROLE_PLAYERS, {
      uid: roleUid,
      visibleCollections,
    });
  }

  /**
   * Answers the tree a thing belongs to along one relation, in the caller's
   * collections: members in order, links by role, and ends.
   */
  async getRelationTree(
    uid: Uid,
    relationUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    return this.sendRequestMessage(FactActions.GET_RELATION_TREE, {
      uid,
      relationUid,
      visibleCollections,
    });
  }

  async getRolePlayers(
    relTypeUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const scopedCollections = visibleCollections ?? [];
    const payload = {
      query: `rolePlayers:${relTypeUid}`,
      visibleCollections: scopedCollections,
      filterOptions: { collections: scopedCollections },
    };
    return this.sendRequestMessage(QueryActions.EXECUTE, payload);
  }

  async executeQuery(
    query: string,
    visibleCollections: Uid[],
    options?: { page?: number; pageSize?: number; filterOptions?: any },
  ): Promise<any> {
    const payload = {
      query,
      page: options?.page || 1,
      pageSize: options?.pageSize || 50,
      visibleCollections,
      filterOptions: options?.filterOptions,
    };
    return this.sendRequestMessage(QueryActions.EXECUTE, payload);
  }

  async validateQuery(query: string, visibleCollections: Uid[]): Promise<any> {
    const payload = { query, visibleCollections };
    return this.sendRequestMessage(QueryActions.VALIDATE, payload);
  }

  async getRelatedOnUIDSubtypeCone(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = {
      lh_object_uid,
      rel_type_uid,
      visibleCollections,
    };
    return this.sendRequestMessage(
      FactActions.GET_RELATED_SUBTYPES_CONE,
      payload,
    );
  }

  async getFactsBatch(config: {
    skip: number;
    range: number;
    relTypeUids?: Uid[];
  }): Promise<any> {
    return this.sendRequestMessage(FactActions.BATCH_GET, config);
  }

  async getEntityLineageViaEndpoint(entityUid: Uid): Promise<any> {
    return this.sendRequestMessage(LineageActions.GET, { uid: entityUid });
  }

  async getCoreSample(
    uid: Uid,
    relTypeUid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    return this.sendRequestMessage(LineageActions.GET_CORE_SAMPLE, {
      uid,
      relTypeUid,
      visibleCollections,
    });
  }

  async getFactMetadataUniqueValues(
    field: string,
    visibleCollections: Uid[],
  ): Promise<any> {
    return this.sendRequestMessage("fact:getMetadataUniqueValues", {
      field,
      visibleCollections,
    });
  }

  async getExportPreview(criteria: any): Promise<any> {
    return this.sendRequestMessage("fact:getExportPreview", { criteria });
  }

  async fetchPull(
    rootUid: Uid,
    spec: any,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { rootUid, spec, visibleCollections };
    return this.sendRequestMessage(PullActions.FETCH, payload);
  }

  /**
   * Asks which facts an edited object would mean, writing nothing. Stored
   * facts and names are looked up only in these collections and global facts.
   */
  async scaffoldFacts(
    spec: any,
    payload: any,
    visibleCollections: Uid[],
    options?: any,
  ): Promise<any> {
    const message = { spec, payload, visibleCollections, options };
    return this.sendRequestMessage(PushActions.SCAFFOLD, message);
  }

  async persistFacts(drafts: any[], callerScope: DeleteScope): Promise<any> {
    const message = { drafts, callerScope };
    return this.sendRequestMessage(PushActions.PERSIST, message);
  }

  async relateByTriple(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    rh_object_uid: Uid,
    additionalFields?: any,
  ): Promise<any> {
    const payload = {
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      ...additionalFields,
    };
    return this.sendRequestMessage(FactActions.RELATE_BY_TRIPLE, payload);
  }

  async unrelateByTriple(
    lh_object_uid: Uid,
    rel_type_uid: Uid,
    rh_object_uid: Uid,
    deleteScope: DeleteScope,
  ): Promise<any> {
    const payload = {
      lh_object_uid,
      rel_type_uid,
      rh_object_uid,
      deleteScope,
    };
    return this.sendRequestMessage(FactActions.UNRELATE_BY_TRIPLE, payload);
  }

  async invokeMethod(
    entityUid: Uid,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: Uid[],
    defaultCollectionId?: Uid | null,
    collectionUid?: Uid,
    isAdmin = false,
    ownedCollections: Uid[] = [],
    caller?: MethodCaller,
  ): Promise<any> {
    const payload = {
      entityUid,
      methodName,
      params,
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      isAdmin,
      ownedCollections,
      ...callerFields(caller),
    };
    return this.sendRequestMessage(MethodActions.INVOKE, payload);
  }

  async listMethods(
    entityUid: Uid,
    visibleCollections: Uid[],
    forIndividuals = false,
  ): Promise<any> {
    const payload = { entityUid, visibleCollections, forIndividuals };
    return this.sendRequestMessage(MethodActions.LIST, payload);
  }

  async dryRunInvokeMethod(
    entityUid: Uid,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: Uid[],
    defaultCollectionId?: Uid | null,
    collectionUid?: Uid,
    dsl?: string,
    isAdmin = false,
    ownedCollections: Uid[] = [],
    caller?: MethodCaller,
  ): Promise<any> {
    const payload = {
      entityUid,
      methodName,
      params,
      visibleCollections,
      defaultCollectionId,
      collectionUid,
      dsl,
      isAdmin,
      ownedCollections,
      ...callerFields(caller),
    };
    return this.sendRequestMessage(
      MethodActions.DRY_RUN,
      payload,
      DRY_RUN_TIMEOUT_MS,
    );
  }

  /**
   * Answers what a script of method calls would do, writing nothing. A failing
   * step resolves with `ok: false`; a malformed script or a denial rejects.
   */
  async dryRunMethodScript(
    payload: MethodDryRunScriptPayload,
  ): Promise<MethodDryRunScriptResult> {
    return this.sendRequestMessage(
      MethodActions.DRY_RUN_SCRIPT,
      payload,
      DRY_RUN_TIMEOUT_MS,
    );
  }

  /**
   * Commits a script that was dry-run, with that dry run's key; answers
   * committed, refused or uncertain. Refuses at once when Archivist isn't
   * connected. With no answer in time the outcome is `uncertain`.
   */
  async commitMethodScript(
    payload: MethodCommitScriptPayload,
  ): Promise<MethodCommitScriptResult> {
    if (!this.isConnected()) {
      throw new Error(
        "Archivist isn't connected; nothing was committed. Try again.",
      );
    }
    try {
      return await this.sendRequestMessage(
        MethodActions.COMMIT_SCRIPT,
        payload,
        DRY_RUN_TIMEOUT_MS,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("Request timeout")
      ) {
        return {
          outcome: "uncertain",
          message: SCRIPT_COMMIT_UNCERTAIN_MESSAGE,
        };
      }
      throw error;
    }
  }

  async listAllMethods(): Promise<any> {
    return this.sendRequestMessage(MethodActions.LIST_ALL, {});
  }

  async resolveMethod(
    entityUid: Uid,
    methodName: string,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { entityUid, methodName, visibleCollections };
    return this.sendRequestMessage(MethodActions.RESOLVE, payload);
  }

  /**
   * Answers what defining a method would store and why it would be refused,
   * writing nothing. Admins only.
   */
  async previewDefineMethod(
    definition: MethodDefineInput,
    callerScope: DeleteScope,
  ): Promise<MethodAuthorPreview> {
    return this.sendRequestMessage(MethodActions.PREVIEW_DEFINE, {
      ...definition,
      callerScope,
    });
  }

  async defineMethod(
    definition: MethodDefineInput,
    callerScope: DeleteScope,
    key: string,
  ): Promise<MethodAuthorResult> {
    return this.authorWrite(MethodActions.DEFINE, {
      ...definition,
      callerScope,
      key,
    });
  }

  async previewUpdateMethod(
    methodEntityUid: Uid,
    updates: MethodUpdateInput,
    callerScope: DeleteScope,
  ): Promise<MethodAuthorPreview> {
    return this.sendRequestMessage(MethodActions.PREVIEW_UPDATE, {
      methodEntityUid,
      ...updates,
      callerScope,
    });
  }

  async updateMethodDefinition(
    methodEntityUid: Uid,
    updates: MethodUpdateInput,
    callerScope: DeleteScope,
    key: string,
  ): Promise<MethodAuthorResult> {
    return this.authorWrite(MethodActions.UPDATE_DEFINITION, {
      methodEntityUid,
      ...updates,
      callerScope,
      key,
    });
  }

  async previewRemoveMethod(
    methodEntityUid: Uid,
    deleteScope: DeleteScope,
  ): Promise<MethodAuthorPreview> {
    return this.sendRequestMessage(MethodActions.PREVIEW_REMOVE, {
      methodEntityUid,
      deleteScope,
    });
  }

  async removeMethodDefinition(
    methodEntityUid: Uid,
    deleteScope: DeleteScope,
    key: string,
  ): Promise<MethodAuthorResult> {
    return this.authorWrite(MethodActions.REMOVE_DEFINITION, {
      methodEntityUid,
      deleteScope,
      key,
    });
  }

  /**
   * A method write, decided here in two cases, as for a script commit:
   * Archivist isn't connected → refused at once (rejects), never queued and
   * sent later; no answer in time → `uncertain`, since it may still land.
   */
  private async authorWrite(
    action: string,
    payload: Record<string, unknown>,
  ): Promise<MethodAuthorResult> {
    if (!this.isConnected()) {
      throw new Error(
        "Archivist isn't connected; nothing was written. Try again.",
      );
    }
    try {
      return await this.sendRequestMessage(action, payload);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("Request timeout")
      ) {
        return {
          outcome: "uncertain",
          message: METHOD_AUTHOR_UNCERTAIN_MESSAGE,
        };
      }
      throw error;
    }
  }

  async getMethodDefKindUid(): Promise<{ methodDefKindUid: Uid }> {
    return this.sendRequestMessage(MethodActions.GET_DEF_KIND_UID, {});
  }
}
