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

/**
 * The method dry runs check every fact they would write with Submit's
 * validation (#1265), which can take well over the usual 30 s; Archivist
 * stops a script's steps in time to answer within this (#1264).
 */
export const DRY_RUN_TIMEOUT_MS = 120_000;

/** Who calls a method (#1454): the session's username and person UID. */
export interface MethodCaller {
  author: string;
  authorUid?: number | null;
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

    // Listen for fact deletion events and forward to registered handlers
    this.socket.on("fact:deleted", (eventData) => {
      this.emitToHandlers("fact:deleted", eventData);
    });

    // Listen for entity deletion events and forward to registered handlers
    this.socket.on(EntityEvents.DELETED, (eventData) => {
      this.emitToHandlers(EntityEvents.DELETED, eventData);
    });

    // Committed rewrites of existing facts (#1377), and facts announced
    // after direct SQL (#951): Aperture updates the copies its environments
    // hold.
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

  // =====================================================
  // FACT OPERATIONS
  // =====================================================

  async createFact(fact: any): Promise<any> {
    return this.sendRequestMessage(FactActions.CREATE, fact);
  }

  async getFact(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET, payload);
  }

  async getFacts(
    factUIDs: number[],
    visibleCollections: number[],
  ): Promise<any> {
    // For multiple facts, make multiple calls or use batch operation
    const promises = factUIDs.map((uid) =>
      this.getFact(uid, visibleCollections),
    );
    return Promise.all(promises);
  }

  // Updates carry the caller description, resolved by Portal from the
  // session; Archivist decides on the fact's stored collection (#1051).
  async updateFact(fact: any, callerScope: DeleteScope): Promise<any> {
    return this.sendRequestMessage(FactActions.UPDATE, {
      ...fact,
      callerScope,
    });
  }

  // Deletes carry the caller's DeleteScope, resolved by Portal from the
  // session; Archivist enforces it (#1045).
  async deleteFact(fact_uid: number, deleteScope: DeleteScope): Promise<any> {
    const payload = { fact_uid, deleteScope };
    return this.sendRequestMessage(FactActions.DELETE, payload);
  }

  async getSubtypes(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_SUBTYPES, payload);
  }

  async getSubtypesCone(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, includeSubtypes: true, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_SUBTYPES_CONE, payload);
  }

  async getSupertypes(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_SUPERTYPES, payload);
  }

  async getSpecializationHierarchy(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      SpecializationActions.SPECIALIZATION_HIERARCHY_GET,
      payload,
    );
  }

  async getSpecializationFact(
    userId: number,
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, userId, visibleCollections };
    return this.sendRequestMessage(
      SpecializationActions.SPECIALIZATION_FACT_GET,
      payload,
    );
  }

  async getQualificationFact(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_QUALIFICATION_FACT, payload);
  }

  async getQualifications(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_QUALIFICATIONS, payload);
  }

  async getClassified(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_CLASSIFIED, payload);
  }

  async getClassifiedRecursive(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, recursive: true, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_CLASSIFIED, payload);
  }

  async getClassificationFact(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      FactActions.GET_CLASSIFICATION_FACT,
      payload,
    );
  }

  async getDefinitiveFacts(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_DEFINITIVE, payload);
  }

  async getDefinitiveFactsBatch(
    uids: number[],
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_DEFINITIVE_BATCH, payload);
  }

  async getFactsRelatingEntities(
    uid1: number,
    uid2: number,
    visibleCollections: number[],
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

  // callerScope: who is writing, for Archivist to decide (#1102). The kind
  // is global unless a collection is given.
  async createKind(
    parentUID: number,
    parentName: string,
    name: string,
    definition: string,
    callerScope: DeleteScope,
  ): Promise<any> {
    const payload = {
      lh_object_uid: 1, // temporary UID will be assigned by system
      rh_object_uid: parentUID,
      rel_type_uid: 1146, // specialization relationship
      lh_object_name: name,
      rh_object_name: parentName,
      rel_type_name: "is a specialization of",
      full_definition: definition,
      callerScope,
    };
    return this.sendRequestMessage(FactActions.CREATE, payload);
  }

  // callerScope: who is writing, for Archivist to decide (#1102); Archivist
  // names the collection from its uid. A null collection is global.
  async createIndividual(
    kindUID: number,
    kindName: string,
    name: string,
    definition: string,
    collectionUid: number | null,
    callerScope: DeleteScope,
  ): Promise<any> {
    const payload: Record<string, unknown> = {
      lh_object_uid: 1, // temporary UID will be assigned by system
      rh_object_uid: kindUID,
      rel_type_uid: 1225, // classification relationship
      lh_object_name: name,
      rh_object_name: kindName,
      rel_type_name: "is classified as a",
      full_definition: definition,
      // description surfaces read partial_definition (model views), so
      // populate BOTH columns from the same definition text
      partial_definition: definition,
      collection_uid: collectionUid,
      callerScope,
    };
    return this.sendRequestMessage(FactActions.CREATE, payload);
  }

  // =====================================================
  // ENTITY OPERATIONS
  // =====================================================

  async getEntity(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_DEFINITIVE, payload);
  }

  async getCategory(uid: number, visibleCollections?: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(EntityActions.CATEGORY_GET, payload);
  }

  /** With `depth`, each thing also says how deep it stands below its category root (#1401). */
  async getEntitiesMetadata(
    uids: number[],
    visibleCollections: number[],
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

  async getEntityType(uid: number): Promise<any> {
    const payload = { uid };
    return this.sendRequestMessage(EntityActions.TYPE_GET, payload);
  }

  async getEntityCategory(
    uid: number,
    visibleCollections?: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(EntityActions.CATEGORY_GET, payload);
  }

  async deleteEntity(uid: number, deleteScope: DeleteScope): Promise<any> {
    const payload = { uid, deleteScope };
    return this.sendRequestMessage(EntityActions.DELETE, payload);
  }

  async deleteEntities(uids: number[], deleteScope: DeleteScope): Promise<any> {
    const payload = { uids, deleteScope };
    return this.sendRequestMessage(EntityActions.DELETE_BATCH, payload);
  }

  async resolveUIDs(
    uids: number[],
    visibleCollections?: number[],
  ): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(EntityActions.BATCH_RESOLVE, payload);
  }

  // callerScope: optional; with it each collection says whether that caller
  // may write to it (#1102).
  async getEntityCollections(
    includeCounts: boolean = true,
    visibleCollections: number[],
    callerScope?: DeleteScope,
  ): Promise<any> {
    const payload = { includeCounts, visibleCollections, callerScope };
    return this.sendRequestMessage(EntityActions.COLLECTIONS_GET, payload);
  }

  async getPublicCollectionUids(): Promise<number[]> {
    return this.sendRequestMessage(EntityActions.PUBLIC_COLLECTIONS_GET, {});
  }

  // Creates a private collection whose classification lives in itself
  // (#1288); Portal records its owner in Shutter.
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

  async allocateUIDs(count: number): Promise<number[]> {
    const result = await this.sendRequestMessage(UIDActions.BATCH, { count });
    return result as number[];
  }

  async calibrateTempUIDCounters(): Promise<any> {
    return this.sendRequestMessage(UIDActions.CALIBRATE_COUNTERS, {});
  }

  // Taxonomy cache administration (#1047)

  async reconcileTaxonomyCache(
    uids: number[],
  ): Promise<TaxonomyReconcileSummary> {
    return this.sendRequestMessage(TaxonomyActions.RECONCILE, { uids });
  }

  /** Starts a full rebuild, or reports the one running; poll the status. */
  async startTaxonomyRebuild(): Promise<TaxonomyRebuildStatus> {
    return this.sendRequestMessage(TaxonomyActions.REBUILD_START, {});
  }

  async getTaxonomyRebuildStatus(): Promise<TaxonomyRebuildStatus> {
    return this.sendRequestMessage(TaxonomyActions.REBUILD_STATUS, {});
  }

  // Entity embeddings backfill (#963)

  /** Starts a backfill, or reports the one running; poll the status. */
  async startEmbeddingBackfill(
    payload: EmbeddingBackfillPayload = {},
  ): Promise<EmbeddingBackfillStatus> {
    return this.sendRequestMessage(EmbeddingActions.BACKFILL_START, payload);
  }

  async getEmbeddingBackfillStatus(): Promise<EmbeddingBackfillStatus> {
    return this.sendRequestMessage(EmbeddingActions.BACKFILL_STATUS, {});
  }

  // Dashboard stats (#1043). Both refuse at once while Archivist is away:
  // a request queued for the reconnect would answer a page long gone.

  async getStats(payload: StatsGetPayload): Promise<StatsSnapshot> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(StatsActions.GET, payload);
  }

  async runStatsSweep(
    payload: StatsRunSweepPayload,
  ): Promise<StatsSweepResult> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(StatsActions.RUN_SWEEP, payload);
  }

  // Things cut off from "anything", and re-attaching them (#1397). All three
  // refuse at once while Archivist is away: an attach queued for the
  // reconnect would write after its caller gave up.

  async listCutOff(payload: ReconcileListPayload): Promise<CutOffList> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(ReconcileActions.LIST_CUT_OFF, payload);
  }

  async previewAttach(payload: ReconcileAttachPayload): Promise<AttachPreview> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(ReconcileActions.PREVIEW_ATTACH, payload);
  }

  async attachCutOff(payload: ReconcileAttachPayload): Promise<AttachResult> {
    if (!this.isConnected()) throw new Error("Archivist isn't connected.");
    return this.sendRequestMessage(ReconcileActions.ATTACH, payload);
  }

  // Changing the library on purpose (#1340). Each runs a script's dry run or
  // commit, so it takes the scripts' time limit; both refuse at once while
  // Archivist is away, and a commit with no answer in time is `uncertain`,
  // since Archivist may still be writing it.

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

  // Renames / redescribes a collection. `callerScope` describes the caller;
  // Archivist decides (#1072).
  async updateCollection(
    collectionData: { uid: number; name: string; description?: string },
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

  // Deletes the collection and all its facts. `deleteScope` describes the
  // caller; Archivist decides (#1061).
  async deleteCollection(uid: number, deleteScope: DeleteScope): Promise<any> {
    const payload = { uid, deleteScope };
    return this.sendRequestMessage(EntityActions.COLLECTION_DELETE, payload);
  }

  // Facts elsewhere that use things defined only in this collection (#1288).
  async getCollectionReferences(
    uid: number,
    callerScope: DeleteScope,
  ): Promise<CollectionReferences> {
    return this.sendRequestMessage(EntityActions.COLLECTION_REFERENCES, {
      uid,
      callerScope,
    });
  }

  // Deletes a collection's facts and keeps the collection (#1288); refused
  // while referenced unless confirmed, as a delete is (#1314).
  async emptyCollection(
    uid: number,
    callerScope: DeleteScope,
  ): Promise<CollectionEmptied> {
    return this.sendRequestMessage(EntityActions.COLLECTION_EMPTY, {
      uid,
      callerScope,
    });
  }

  // Renames an entity everywhere it is named. `callerScope` describes the
  // caller; Archivist decides (#1074).
  async renameEntity(
    entityUid: number,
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
   * Fetch a relation kind's surface forms (#832) — canonical + synonyms (1981)
   * then inverse phrases (1986) — as a stable ordered list. Ontological/global
   * (the kind's names are not collection-scoped data).
   */
  async getRelationNames(
    uid: number,
  ): Promise<{ forms: { label: string; isInverse: boolean }[] }> {
    return this.sendRequestMessage(FactActions.GET_RELATION_NAMES, { uid });
  }

  // =====================================================
  // KIND OPERATIONS
  // =====================================================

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
    visibleCollections?: number[],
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

  // =====================================================
  // SEARCH OPERATIONS
  // =====================================================

  async searchText(
    query: string,
    visibleCollections: number[],
    collectionUID?: number,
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
   * search:hybrid (#959): things whose names look like the query, one hit per
   * thing, best first, in the caller's collections.
   */
  async searchHybrid(
    input: HybridSearchInput,
    visibleCollections: number[],
  ): Promise<HybridSearchResult> {
    return this.sendRequestMessage(SearchActions.HYBRID, {
      ...input,
      visibleCollections,
    });
  }

  /**
   * search:resolve (#1309): which existing thing each mention means, in the
   * caller's collections, with the candidates and their evidence. A hidden
   * `under` or related UID is refused (an error), never answered empty.
   */
  async resolve(
    input: ResolveInput,
    visibleCollections: number[],
  ): Promise<ResolveResult> {
    return this.sendRequestMessage(SearchActions.RESOLVE, {
      ...input,
      visibleCollections,
    });
  }

  /**
   * search:suggest-supertype (#1427): which existing kinds each new concept is
   * a kind of, in the caller's collections, with the candidates' cards. With
   * NOUS away the candidates still come back, every status `review`.
   */
  async suggestSupertype(
    input: SuggestSupertypeInput,
    visibleCollections: number[],
  ): Promise<SuggestSupertypeResult> {
    return this.sendRequestMessage(SearchActions.SUGGEST_SUPERTYPE, {
      ...input,
      visibleCollections,
    });
  }

  async textSearch(
    searchTerm: string,
    visibleCollections: number[],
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
    visibleCollections: number[],
  ): Promise<any> {
    const payload = {
      searchTerm: searchTerm,
      filter: { exactMatch: true },
      visibleCollections,
    };
    return this.sendRequestMessage(SearchActions.GENERAL, payload);
  }

  async searchUid(
    uid: string | number,
    visibleCollections: number[],
  ): Promise<any> {
    const parsedUid = typeof uid === "string" ? Number(uid) : uid;
    const payload = { uid: parsedUid, visibleCollections };
    return this.sendRequestMessage(SearchActions.UID, payload);
  }

  async uidSearch(uid: number, visibleCollections: number[]): Promise<any> {
    return this.searchUid(uid, visibleCollections);
  }

  // =====================================================
  // SUBMISSION OPERATIONS
  // =====================================================

  async submitFact(factData: any): Promise<any> {
    return this.sendRequestMessage(FactActions.SUBMIT_FACT, factData);
  }

  async submitDefinition(
    fact_uid: number,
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

  async submitCollection(
    fact_uid: number,
    collection_uid: number,
    collection_name: string,
  ): Promise<any> {
    const payload = {
      facts: [
        {
          lh_object_uid: fact_uid,
          rh_object_uid: collection_uid,
          rel_type_uid: 1, // Placeholder - would need appropriate relation type
          collection_name,
        },
      ],
    };
    return this.sendRequestMessage(FactActions.SUBMIT_BATCH, payload);
  }

  async submitName(fact_uid: number, name: string): Promise<any> {
    const payload = {
      facts: [
        {
          lh_object_uid: fact_uid,
          rh_object_uid: 1, // Placeholder - entity being named
          rel_type_uid: 1, // Placeholder - would need appropriate relation type
          name,
        },
      ],
    };
    return this.sendRequestMessage(FactActions.SUBMIT_BATCH, payload);
  }

  async validateFact(factData: any): Promise<any> {
    return this.sendRequestMessage(FactActions.VALIDATE, factData);
  }

  async submitFactBatch(batchData: any): Promise<any> {
    return this.sendRequestMessage(FactActions.SUBMIT_BATCH, batchData);
  }

  /**
   * What submitFactBatch would say about these facts, without writing them
   * (#1105). A rejection resolves as `{ valid: false, … }`; it doesn't throw.
   * With the caller's `visibleCollections`, duplicates are reported too (#810).
   */
  async validateFactBatch(
    facts: any[],
    visibleCollections?: number[],
  ): Promise<FactValidateBatchResult> {
    return this.sendRequestMessage(FactActions.VALIDATE_BATCH, {
      facts,
      ...(visibleCollections ? { visibleCollections } : {}),
    });
  }

  // =====================================================
  // SPECIALIZED OPERATIONS (from Aperture implementation)
  // ======================================================

  async getAllRelated(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(FactActions.GET_ALL_RELATED, payload);
  }

  // #948: fact instances of a relation kind (exact or subtype cone),
  // collection-scoped and paginated.
  async getFactInstancesOfRelation(
    relTypeUid: number,
    visibleCollections: number[],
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
    entityUid: number,
    relTypeUid: number,
    visibleCollections: number[],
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
    entityUid: number,
    relTypeUid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const scopedCollections = visibleCollections ?? [];
    const payload = {
      query: `recursiveTo:${entityUid}:${relTypeUid}`,
      visibleCollections: scopedCollections,
      filterOptions: { collections: scopedCollections },
    };
    return this.sendRequestMessage(QueryActions.EXECUTE, payload);
  }

  async getRequiredRoles(
    relTypeUid: number,
    _visibleCollections?: number[],
  ): Promise<any> {
    // #841: resolve the relation kind's effective required role-1/role-2
    // (inherited up the 1146 hierarchy) via the dedicated action. Replaces a
    // dead stub that sent an invalid GEL `requiredRoles:${uid}` query.
    // visibleCollections is accepted for call-site compatibility but unused —
    // required roles are unscoped ontological data on the relation kind.
    return this.sendRequestMessage(FactActions.GET_REQUIRED_ROLES, {
      uid: relTypeUid,
    });
  }

  /**
   * The kinds that can play a role, nearest grant first, from grants in the
   * caller's collections (#1246): raw 4714 rows, the player on the LH and
   * the granting level on the RH.
   */
  async getPossibleRolePlayers(
    roleUid: number,
    visibleCollections: number[],
  ): Promise<any> {
    return this.sendRequestMessage(FactActions.GET_POSSIBLE_ROLE_PLAYERS, {
      uid: roleUid,
      visibleCollections,
    });
  }

  /**
   * #1358: the tree `uid` belongs to along `relationUid` (members in order,
   * links by role, ends), in the caller's collections. Clarity2's value model
   * reads 1393 with it, as the version methods do.
   */
  async getRelationTree(
    uid: number,
    relationUid: number,
    visibleCollections: number[],
  ): Promise<any> {
    return this.sendRequestMessage(FactActions.GET_RELATION_TREE, {
      uid,
      relationUid,
      visibleCollections,
    });
  }

  async getRolePlayers(
    relTypeUid: number,
    visibleCollections: number[],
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
    visibleCollections: number[],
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

  async validateQuery(
    query: string,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { query, visibleCollections };
    return this.sendRequestMessage(QueryActions.VALIDATE, payload);
  }

  // =====================================================
  //
  // ======================================================

  async getRelatedOnUIDSubtypeCone(
    lh_object_uid: number,
    rel_type_uid: number,
    visibleCollections: number[],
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

  // Connection utilities inherited from BaseWebSocketClient

  async getFactsBatch(config: {
    skip: number;
    range: number;
    relTypeUids?: number[];
  }): Promise<any> {
    return this.sendRequestMessage(FactActions.BATCH_GET, config);
  }

  async getEntityLineageViaEndpoint(entityUid: number): Promise<any> {
    return this.sendRequestMessage(LineageActions.GET, { uid: entityUid });
  }

  async getCoreSample(
    uid: number,
    relTypeUid: number,
    visibleCollections: number[],
  ): Promise<any> {
    return this.sendRequestMessage(LineageActions.GET_CORE_SAMPLE, {
      uid,
      relTypeUid,
      visibleCollections,
    });
  }

  // =====================================================
  // EXPORT OPERATIONS
  // =====================================================

  async getFactMetadataUniqueValues(
    field: string,
    visibleCollections: number[],
  ): Promise<any> {
    return this.sendRequestMessage("fact:getMetadataUniqueValues", {
      field,
      visibleCollections,
    });
  }

  async getExportPreview(criteria: any): Promise<any> {
    return this.sendRequestMessage("fact:getExportPreview", { criteria });
  }

  // =====================================================
  // PULL API OPERATIONS
  // =====================================================

  async fetchPull(
    rootUid: number,
    spec: any,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { rootUid, spec, visibleCollections };
    return this.sendRequestMessage(PullActions.FETCH, payload);
  }

  // =====================================================
  // SCAFFOLD API OPERATIONS (Push without persistence)
  // =====================================================

  async scaffoldFacts(spec: any, payload: any, options?: any): Promise<any> {
    const message = { spec, payload, options };
    return this.sendRequestMessage(PushActions.SCAFFOLD, message);
  }

  // =====================================================
  // PERSIST API OPERATIONS (Persists scaffolded facts)
  // =====================================================

  async persistFacts(drafts: any[], callerScope: DeleteScope): Promise<any> {
    const message = { drafts, callerScope };
    return this.sendRequestMessage(PushActions.PERSIST, message);
  }

  // =====================================================
  // FACT RELATE/UNRELATE OPERATIONS
  // =====================================================

  async relateByTriple(
    lh_object_uid: number,
    rel_type_uid: number,
    rh_object_uid: number,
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
    lh_object_uid: number,
    rel_type_uid: number,
    rh_object_uid: number,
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

  // =====================================================
  // METHOD RUNTIME OPERATIONS
  // =====================================================

  async invokeMethod(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    isAdmin = false,
    ownedCollections: number[] = [],
    // Who called (#1454): the author of the facts the method writes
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
    entityUid: number,
    visibleCollections: number[],
    forIndividuals = false,
  ): Promise<any> {
    const payload = { entityUid, visibleCollections, forIndividuals };
    return this.sendRequestMessage(MethodActions.LIST, payload);
  }

  async dryRunInvokeMethod(
    entityUid: number,
    methodName: string,
    params: Record<string, unknown>,
    visibleCollections: number[],
    defaultCollectionId?: number | null,
    collectionUid?: number,
    dsl?: string,
    isAdmin = false,
    ownedCollections: number[] = [],
    // Who called (#1454): the author of what the dry run would write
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
   * Dry-run a script of method calls as one run (#1264). A failing step is
   * an answer with `ok: false`; a malformed script or a denial rejects.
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
   * Commit a script that was dry-run, with that dry run's key (#1276).
   * Archivist answers committed, refused or uncertain. Two cases are decided
   * here:
   * - Archivist isn't connected: refused at once (rejects), never queued and
   *   sent later, when nobody is waiting for the answer;
   * - no answer within DRY_RUN_TIMEOUT_MS: `uncertain`, since Archivist may
   *   still commit it (its own limit is shorter, so this is rare).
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
    entityUid: number,
    methodName: string,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { entityUid, methodName, visibleCollections };
    return this.sendRequestMessage(MethodActions.RESOLVE, payload);
  }

  /**
   * Method authoring (#1326 admins only, #1327 checked): preview a define,
   * update or remove (every check, nothing written), then send the write
   * with the preview's key. `callerScope` / `deleteScope` say who asks.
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
    methodEntityUid: number,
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
    methodEntityUid: number,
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
    methodEntityUid: number,
    deleteScope: DeleteScope,
  ): Promise<MethodAuthorPreview> {
    return this.sendRequestMessage(MethodActions.PREVIEW_REMOVE, {
      methodEntityUid,
      deleteScope,
    });
  }

  async removeMethodDefinition(
    methodEntityUid: number,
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

  async getMethodDefKindUid(): Promise<{ methodDefKindUid: number }> {
    return this.sendRequestMessage(MethodActions.GET_DEF_KIND_UID, {});
  }
}
