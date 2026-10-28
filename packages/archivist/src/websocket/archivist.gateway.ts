import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { EntityHandlers } from "./handlers/entity.handlers";
import {
  EntityActions,
  FactActions,
  KindActions,
  LineageActions,
  MethodActions,
  QueryActions,
  SearchActions,
  SpecializationActions,
  ConceptActions,
  PullActions,
  PushActions,
  UIDActions,
  StatsActions,
  ReconcileActions,
  LibraryEditActions,
  TaxonomyActions,
  TouchedActions,
  EmbeddingActions,
  FactEvents,
  ConceptEvents,
} from "@relica/websocket-contracts";
import { BaseGateway } from "@relica/websocket-contracts/server";
import { FactHandlers } from "./handlers/fact.handlers";
import { KindHandlers } from "./handlers/kind.handlers";
import { LineageHandlers } from "./handlers/lineage.handlers";
import { QueryHandlers } from "./handlers/query.handlers";
import { SearchHandlers } from "./handlers/search.handlers";
import { SpecializationHandlers } from "./handlers/specialization.handlers";
import { PullHandlers } from "./handlers/pull.handlers";
import { ConceptHandlers } from "./handlers/concept.handlers";
import { UIDHandlers } from "./handlers/uid.handlers";
import { MethodHandlers } from "./handlers/method.handlers";
import { TaxonomyHandlers } from "./handlers/taxonomy.handlers";
import { EmbeddingHandlers } from "./handlers/embedding.handlers";
import { TouchedHandlers } from "./handlers/touched.handlers";
import { StatsHandlers } from "./handlers/stats.handlers";
import { ReconcileHandlers } from "./handlers/reconcile.handlers";
import { LibraryHandlers } from "./handlers/library.handlers";
import { DeletionEventBus } from "../events/deletion-event-bus.service";
import { ThingChangeBus } from "../events/thing-change-bus.service";
import { changeBroadcastOf } from "./change-broadcast";

@WebSocketGateway(BaseGateway.createGatewayConfig())
export class ArchivistGateway extends BaseGateway {
  @WebSocketServer()
  server: Server;

  constructor(
    private readonly entityHandlers: EntityHandlers,
    private readonly factHandlers: FactHandlers,
    private readonly kindHandlers: KindHandlers,
    private readonly lineageHandlers: LineageHandlers,
    private readonly queryHandlers: QueryHandlers,
    private readonly searchHandlers: SearchHandlers,
    private readonly specializationHandlers: SpecializationHandlers,
    private readonly conceptHandlers: ConceptHandlers,
    private readonly pullHandlers: PullHandlers,
    private readonly uidHandlers: UIDHandlers,
    private readonly methodHandlers: MethodHandlers,
    private readonly taxonomyHandlers: TaxonomyHandlers,
    private readonly embeddingHandlers: EmbeddingHandlers,
    private readonly deletionEvents: DeletionEventBus,
    private readonly thingChanges: ThingChangeBus,
    private readonly touchedHandlers: TouchedHandlers,
    private readonly statsHandlers: StatsHandlers,
    private readonly reconcileHandlers: ReconcileHandlers,
    private readonly libraryHandlers: LibraryHandlers,
  ) {
    super("Archivist");
  }

  protected onGatewayInit(server: Server): void {
    // Services announce committed deletions; every connected service hears
    // them (Aperture evicts the facts from environments) (#1050).
    this.deletionEvents.onFactsDeleted((event) =>
      server.emit(FactEvents.DELETED, event),
    );
    this.deletionEvents.onEntitiesDeleted((event) =>
      server.emit(ConceptEvents.DELETED, event),
    );

    // And committed rewrites of existing facts (edits, renames, collection
    // updates), whoever made them, so Aperture updates the copies its
    // environments hold (#1377). The handlers broadcast none of these.
    this.thingChanges.onChange((change) => {
      const broadcast = changeBroadcastOf(change);
      if (broadcast) server.emit(broadcast.event, broadcast.payload);
    });
  }

  // =====================================================
  // PING/HEALTH
  // =====================================================

  @SubscribeMessage("ping")
  handlePing(@ConnectedSocket() client: Socket) {
    return super.handlePing(client);
  }

  @SubscribeMessage("health")
  handleHealth(@ConnectedSocket() client: Socket) {
    return super.handleHealthCheck(client);
  }

  // =====================================================
  // ENTITY SERVICE
  // =====================================================

  @SubscribeMessage(EntityActions.METADATA_GET)
  async handleEntitiesMetadata(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.entityHandlers.handleEntitiesMetadata(payload),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.BATCH_RESOLVE)
  async handleEntityBatchResolve(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handleEntityBatchResolve(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.CATEGORY_GET)
  async handleEntityCategoryGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.entityHandlers.handleEntityCategoryGet(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.TYPE_GET)
  async handleEntityTypeGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.entityHandlers.handleEntityTypeGet(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTIONS_GET)
  async handleEntityCollectionsGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handleEntityCollectionsGet(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTION_CREATE)
  async handleEntityCollectionCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handleEntityCollectionCreate(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTION_UPDATE)
  async handleEntityCollectionUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handleEntityCollectionUpdate(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTION_DELETE)
  async handleEntityCollectionDelete(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handleEntityCollectionDelete(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTION_REFERENCES)
  async handleEntityCollectionReferences(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handleEntityCollectionReferences(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.COLLECTION_EMPTY)
  async handleEntityCollectionEmpty(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handleEntityCollectionEmpty(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.RENAME)
  async handleEntityRename(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.entityHandlers.handleEntityRename(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.PUBLIC_COLLECTIONS_GET)
  async handlePublicCollectionsGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handlePublicCollectionsGet(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(EntityActions.PERSONAL_COLLECTION_CREATE)
  async handlePersonalCollectionCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.entityHandlers.handlePersonalCollectionCreate(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // CONCEPT SERVICE
  // =====================================================

  @SubscribeMessage(ConceptActions.DELETE)
  async handleConceptDelete(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.conceptHandlers.handleConceptDelete(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(ConceptActions.DELETE_BATCH)
  async handleConceptDeleteBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.conceptHandlers.handleConceptsDelete(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // PULL SERVICE
  // =====================================================

  @SubscribeMessage(PullActions.FETCH)
  async handlePullFetch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.pullHandlers.handlePullFetch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(PushActions.SCAFFOLD)
  async handlePushScaffold(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.pullHandlers.handlePushScaffold(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(PushActions.PERSIST)
  async handlePushPersist(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.pullHandlers.handlePushPersist(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // FACT SERVICE
  // =====================================================

  @SubscribeMessage(FactActions.CREATE)
  async handleFactCreate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactCreate(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.UPDATE)
  async handleFactUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactUpdate(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.UPSERT)
  async handleFactUpsert(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactUpsert(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.UPSERT_BATCH)
  async handleFactUpsertBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactUpsertBatch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.DELETE)
  async handleFactDelete(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactDelete(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET)
  async handleFactGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactGet(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_DEFINITIVE)
  async handleFactGetDefinitive(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const result = await this.factHandlers.handleFactGetDefinitive(
          payload,
          client,
        );
        if (result.length > 0) {
          return result;
        } else {
          return null;
        }
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_DEFINITIVE_BATCH)
  async handleFactGetDefinitiveBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const result = await this.factHandlers.handleFactGetDefinitiveBatch(
          payload,
          client,
        );
        return result;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_ALL_RELATED)
  async handleFactGetAllRelated(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetAllRelated(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_SUBTYPES)
  async handleFactGetSubtypes(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactGetSubtypes(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_SUBTYPES_CONE)
  async handleFactGetSubtypesCone(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactGetSubtypesCone(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_SUPERTYPES)
  async handleFactGetSupertypes(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactGetSupertypes(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_CLASSIFIED)
  async handleFactGetClassified(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactGetClassified(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.VALIDATE)
  async handleFactValidate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactValidate(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.BATCH_GET)
  async handleFactBatchGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactBatchGet(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.COUNT)
  async handleFactCount(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactCount(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.SUBMIT_FACT)
  async handleFactSubmitFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactSubmitFact(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.SUBMIT_BATCH)
  async handleFactSubmitBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactSubmitBatch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.VALIDATE_BATCH)
  async handleFactValidateBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleFactValidateBatch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage("fact:getMetadataUniqueValues")
  async handleGetFactMetadataUniqueValues(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetUniqueFactValues(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage("fact:getExportPreview")
  async handleGetExportPreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetExportPreview(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage("fact:getFilteredFactsForExport")
  async handleGetFilteredFactsForExport(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.queryHandlers.handleQueryExecute(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // NEW FACT ENDPOINTS (migrated from FactController)
  // =====================================================

  @SubscribeMessage(FactActions.GET_CLASSIFICATION_FACT)
  async handleGetClassificationFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetClassificationFact(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_CLASSIFICATION_FACTS)
  async handleGetClassificationFacts(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetClassificationFacts(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_SPECIALIZATION_HIERARCHY)
  async handleGetSpecializationHierarchy(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetSpecializationHierarchy(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_SH)
  async handleGetSH(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetSH(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_SPECIALIZATION_FACT)
  async handleGetSpecializationFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetSpecializationFact(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_SPECIALIZATION_FACTS)
  async handleGetSpecializationFacts(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetSpecializationFacts(payload, client),
      message,
      client,
    );
  }

  // @SubscribeMessage(FactActions.GET_SPECIALIZATION_FACT)
  @SubscribeMessage(FactActions.GET_QUALIFICATION_FACT)
  async handleGetQualificationFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetQualificationFact(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_QUALIFICATIONS)
  async handleGetQualifications(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetQualifications(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_SYNONYMS)
  async handleGetSynonyms(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetSynonyms(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_INVERSES)
  async handleGetInverses(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetInverses(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_RELATION_NAMES)
  async handleGetRelationNames(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetRelationNames(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_FACTS_ABOUT_KIND)
  async handleGetFactsAboutKind(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetFactsAboutKind(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_FACTS_ABOUT_INDIVIDUAL)
  async handleGetFactsAboutIndividual(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetFactsAboutIndividual(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_FACTS_ABOUT_RELATION)
  async handleGetFactsAboutRelation(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetFactsAboutRelation(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_REQUIRED_ROLES)
  async handleGetRequiredRoles(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetRequiredRoles(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_POSSIBLE_ROLE_PLAYERS)
  async handleGetPossibleRolePlayers(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetPossibleRolePlayers(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_RELATION_TREE)
  async handleGetRelationTree(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetRelationTree(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_FACT_INSTANCES)
  async handleGetFactInstances(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleGetFactInstances(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_FACTS_RELATING_ENTITIES)
  async handleGetFactsRelatingEntities(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetFactsRelatingEntities(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.DELETE_BATCH)
  async handleDeleteBatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleDeleteBatch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.GET_RELATED_SUBTYPES_CONE)
  async handleGetRelatedSubtypesCone(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.factHandlers.handleGetRelatedSubtypesCone(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.RELATE_BY_TRIPLE)
  async handleRelateByTriple(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleRelateByTriple(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(FactActions.UNRELATE_BY_TRIPLE)
  async handleUnrelateByTriple(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.factHandlers.handleUnrelateByTriple(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // KIND SERVICE
  // =====================================================

  @SubscribeMessage(KindActions.LIST)
  async handleKindsListGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.kindHandlers.handleKindsList(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // LINEAGE SERVICE
  // =====================================================

  @SubscribeMessage(LineageActions.GET)
  async handleLineageGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.lineageHandlers.handleLineageGet(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(LineageActions.GET_CORE_SAMPLE)
  async handleLineageGetCoreSample(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.lineageHandlers.handleLineageGetCoreSample(payload, client),
      message,
      client,
    );
  }
  // =====================================================
  // QUERY SERVICE
  // =====================================================

  @SubscribeMessage(QueryActions.EXECUTE)
  async handleQueryExecute(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      // Note: QueryHandlers expect the full message, not just payload
      async (payload) => {
        return await this.queryHandlers.handleQueryExecute(payload, client);
      },
      message,
      client,
    );
  }

  @SubscribeMessage(QueryActions.VALIDATE)
  async handleQueryValidate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      // Note: QueryHandlers expect the full message, not just payload
      (payload) => this.queryHandlers.handleQueryValidate(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(QueryActions.PARSE)
  async handleQueryParse(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.queryHandlers.handleQueryParse(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // SEARCH SERVICE
  // =====================================================

  @SubscribeMessage(SearchActions.GENERAL)
  async handleSearchGeneral(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.searchHandlers.handleGeneralSearch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(SearchActions.HYBRID)
  async handleSearchHybrid(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.searchHandlers.handleHybridSearch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(SearchActions.RESOLVE)
  async handleSearchResolve(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.searchHandlers.handleResolve(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(SearchActions.SUGGEST_SUPERTYPE)
  async handleSearchSuggestSupertype(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.searchHandlers.handleSuggestSupertype(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(SearchActions.INDIVIDUAL)
  async handleSearchIndividual(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.searchHandlers.handleIndividualSearch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(SearchActions.KIND)
  async handleSearchKind(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.searchHandlers.handleKindSearch(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(SearchActions.EXECUTE)
  async handleSearchExecute(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      // Note: SearchHandlers expect the full message, not just payload
      () => this.searchHandlers.handleExecuteSearch(message, client),
      message,
      client,
    );
  }

  @SubscribeMessage(SearchActions.UID)
  async handleSearchUid(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.searchHandlers.handleUidSearch(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // SPECIALIZATION SERVICE
  // =====================================================

  @SubscribeMessage(SpecializationActions.SPECIALIZATION_FACT_GET)
  async handleSpecializationFactGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.specializationHandlers.handleSpecializationFactGet(
          payload,
          client,
        ),
      message,
      client,
    );
  }

  @SubscribeMessage(SpecializationActions.SPECIALIZATION_HIERARCHY_GET)
  async handleSpecializationHierarchyGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.specializationHandlers.handleSpecializationHierarchyGet(
          payload,
          client,
        ),
      message,
      client,
    );
  }

  @SubscribeMessage(UIDActions.CALIBRATE_COUNTERS)
  async handleCalibrateTempUIDCounters(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.uidHandlers.handleCalibrateTempUIDCounters(payload, client),
      message,
      client,
    );
  }

  // =====================================================
  // TAXONOMY CACHE ADMINISTRATION (#1047)
  // =====================================================

  @SubscribeMessage(TaxonomyActions.RECONCILE)
  async handleTaxonomyReconcile(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.taxonomyHandlers.handleReconcile(payload),
      message,
      client,
    );
  }

  @SubscribeMessage(TaxonomyActions.REBUILD_START)
  async handleTaxonomyRebuildStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => this.taxonomyHandlers.handleRebuildStart(),
      message,
      client,
    );
  }

  @SubscribeMessage(TaxonomyActions.REBUILD_STATUS)
  async handleTaxonomyRebuildStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => this.taxonomyHandlers.handleRebuildStatus(),
      message,
      client,
    );
  }

  // =====================================================
  // DASHBOARD STATS (#1043)
  // =====================================================

  @SubscribeMessage(StatsActions.GET)
  async handleStatsGet(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.statsHandlers.handleGet(payload),
      message,
      client,
    );
  }

  @SubscribeMessage(StatsActions.RUN_SWEEP)
  async handleStatsRunSweep(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.statsHandlers.handleRunSweep(payload),
      message,
      client,
    );
  }

  // =====================================================
  // THINGS CUT OFF FROM "ANYTHING" (#1397)
  // =====================================================

  @SubscribeMessage(ReconcileActions.LIST_CUT_OFF)
  async handleReconcileList(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.reconcileHandlers.handleList(payload),
      message,
      client,
    );
  }

  @SubscribeMessage(ReconcileActions.PREVIEW_ATTACH)
  async handleReconcilePreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.reconcileHandlers.handlePreview(payload),
      message,
      client,
    );
  }

  @SubscribeMessage(ReconcileActions.ATTACH)
  async handleReconcileAttach(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.reconcileHandlers.handleAttach(payload),
      message,
      client,
    );
  }

  // =====================================================
  // CHANGING THE LIBRARY ON PURPOSE (#1340)
  // =====================================================

  @SubscribeMessage(LibraryEditActions.PREVIEW_EDIT)
  async handleLibraryEditPreview(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.libraryHandlers.handlePreview(payload),
      message,
      client,
    );
  }

  @SubscribeMessage(LibraryEditActions.COMMIT_EDIT)
  async handleLibraryEditCommit(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.libraryHandlers.handleCommit(payload),
      message,
      client,
    );
  }

  // =====================================================
  // AFTER DIRECT SQL (#951)
  // =====================================================

  @SubscribeMessage(TouchedActions.FACTS_TOUCHED)
  async handleFactsTouched(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.touchedHandlers.handleFactsTouched(payload),
      message,
      client,
    );
  }

  // =====================================================
  // ENTITY EMBEDDINGS BACKFILL (#963)
  // =====================================================

  @SubscribeMessage(EmbeddingActions.BACKFILL_START)
  async handleEmbeddingBackfillStart(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.embeddingHandlers.handleBackfillStart(payload),
      message,
      client,
    );
  }

  @SubscribeMessage(EmbeddingActions.BACKFILL_STATUS)
  async handleEmbeddingBackfillStatus(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => this.embeddingHandlers.handleBackfillStatus(),
      message,
      client,
    );
  }

  // =====================================================
  // METHOD RUNTIME
  // =====================================================

  @SubscribeMessage(MethodActions.INVOKE)
  async handleMethodInvoke(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.methodHandlers.handleMethodInvoke(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.LIST)
  async handleMethodList(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.methodHandlers.handleMethodList(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.DRY_RUN)
  async handleMethodDryRun(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.methodHandlers.handleMethodDryRun(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.DRY_RUN_SCRIPT)
  async handleMethodDryRunScript(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.methodHandlers.handleMethodDryRunScript(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.COMMIT_SCRIPT)
  async handleMethodCommitScript(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.methodHandlers.handleMethodCommitScript(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.LIST_ALL)
  async handleMethodListAll(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => this.methodHandlers.handleMethodListAll(),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.RESOLVE)
  async handleMethodResolve(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.methodHandlers.handleMethodResolve(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.DEFINE)
  async handleMethodDefine(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) => this.methodHandlers.handleMethodDefine(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.UPDATE_DEFINITION)
  async handleMethodUpdateDefinition(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.methodHandlers.handleMethodUpdateDefinition(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.REMOVE_DEFINITION)
  async handleMethodRemoveDefinition(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.methodHandlers.handleMethodRemoveDefinition(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.PREVIEW_DEFINE)
  async handleMethodPreviewDefine(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.methodHandlers.handleMethodPreviewDefine(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.PREVIEW_UPDATE)
  async handleMethodPreviewUpdate(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.methodHandlers.handleMethodPreviewUpdate(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.PREVIEW_REMOVE)
  async handleMethodPreviewRemove(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      (payload) =>
        this.methodHandlers.handleMethodPreviewRemove(payload, client),
      message,
      client,
    );
  }

  @SubscribeMessage(MethodActions.GET_DEF_KIND_UID)
  async handleGetDefKindUid(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      () => this.methodHandlers.handleGetDefKindUid(),
      message,
      client,
    );
  }
}
