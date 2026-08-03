import { Injectable } from "@nestjs/common";
import {
  MessageBody,
  ConnectedSocket,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { ArchivistSocketClient } from "@relica/websocket-clients";
import {
  ApertureActions,
  ApertureEvents,
  FactEvents,
  ConceptEvents,
  type EnvironmentChangeOrigin,
} from "@relica/websocket-contracts";
import { BaseGateway } from "@relica/websocket-contracts/server";
import { Server, Socket } from "socket.io";
import { EnvironmentService } from "../environment/environment.service";

@Injectable()
@WebSocketGateway(BaseGateway.createGatewayConfig())
export class ApertureGateway extends BaseGateway {
  @WebSocketServer()
  server: Server;

  constructor(
    private readonly environmentService: EnvironmentService,
    private readonly archivistClient: ArchivistSocketClient,
  ) {
    super("Aperture");
  }

  protected onClientConnect(client: Socket): void {
    client.emit("aperture.connection/established", {
      message: "Connected to Aperture service",
      timestamp: new Date().toISOString(),
    });
  }

  protected onGatewayInit(server: Server): void {
    // Set up fact deletion event listener from Archivist
    this.archivistClient.on(FactEvents.DELETED, async (eventData: any) => {
      await this.handleFactDeleted(eventData);
    });

    // Set up entity deletion event listener from Archivist
    this.archivistClient.on(ConceptEvents.DELETED, async (eventData: any) => {
      await this.handleEntityDeleted(eventData);
    });
  }

  // Cascade evictions, not requests. These fire because a fact or entity was
  // deleted from the GRAPH, so they evict it from every environment holding
  // it — there is no requesting actor, and so deliberately no `origin` (#995).
  // Neither `user` nor `agent` would be true.
  private async handleFactDeleted(eventData: any): Promise<void> {
    const { fact_uid, deletedFact } = eventData;

    try {
      // Find all environments that contain this fact
      const affectedEnvironments =
        await this.environmentService.findEnvironmentsWithFact(fact_uid);

      for (const environment of affectedEnvironments) {
        // Remove the fact from each environment
        await this.environmentService.removeFacts(
          environment.id,
          environment.userId.toString(),
          [fact_uid],
        );

        // Broadcast facts unloaded event for this environment
        this.broadcastFactsUnloaded(
          [fact_uid],
          deletedFact
            ? [deletedFact.lh_object_uid, deletedFact.rh_object_uid]
            : [],
          environment.userId,
          environment.id,
        );
      }
    } catch (error) {
      this.logger.error("Error handling fact deletion event:", error);
    }
  }

  private async handleEntityDeleted(eventData: any): Promise<void> {
    const { uid } = eventData;

    try {
      // Find all environments that contain this entity
      const affectedEnvironments =
        await this.environmentService.findEnvironmentsWithEntity(uid);

      for (const environment of affectedEnvironments) {
        // Remove the entity from each environment (removes all facts involving this entity)
        const result = await this.environmentService.removeEntity(
          environment.id,
          environment.userId.toString(),
          uid,
        );

        // Broadcast facts unloaded event for this environment
        this.broadcastFactsUnloaded(
          result.removedFactUids,
          [uid], // The deleted entity
          environment.userId,
          environment.id,
        );
      }
    } catch (error) {
      this.logger.error("Error handling entity deletion event:", error);
    }
  }

  // Environment Operations
  @SubscribeMessage(ApertureActions.ENVIRONMENT_GET)
  async getEnvironment(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId } = payload;
        let environment;

        if (environmentId) {
          environment = await this.environmentService.findOne(
            environmentId,
            userId,
          );
        } else {
          environment =
            await this.environmentService.findDefaultForUser(userId);
        }

        return environment;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENVIRONMENT_LIST)
  async listEnvironments(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId } = payload;
        const environments = await this.environmentService.findAll(userId);
        return environments;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENVIRONMENT_CREATE)
  async createEnvironment(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, name } = payload;
        const environment = await this.environmentService.create({
          userId,
          name,
        });
        return environment;
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENVIRONMENT_DELETE)
  async deleteEnvironment(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId } = payload;
        await this.environmentService.remove(environmentId, userId);
        return { environmentId, deleted: true };
      },
      message,
      client,
    );
  }

  // Entity Operations
  @SubscribeMessage(ApertureActions.SELECT_ENTITY)
  async selectEntity(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, uid, origin } = payload;
        await this.environmentService.selectEntity(environmentId, userId, uid);

        // Broadcast to all clients
        this.server.emit(ApertureEvents.ENTITY_SELECTED, {
          uid,
          userId,
          environmentId,
          origin,
        });

        return {
          selectedEntity: uid,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENTITY_DESELECT)
  async deselectEntity(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, origin } = payload;
        await this.environmentService.deselectEntity(environmentId, userId);

        // Broadcast to all clients
        this.server.emit(ApertureEvents.ENTITY_DESELECTED, {
          userId,
          environmentId,
          origin,
        });

        return {};
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.SELECT_FACT)
  async selectFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, uid } = payload;
        await this.environmentService.selectFact(environmentId, userId, uid);

        // Broadcast to all clients
        this.server.emit(ApertureEvents.FACT_SELECTED, {
          uid,
          userId,
          environmentId,
          origin: payload.origin,
        });

        return {
          selectedFact: uid,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.DESELECT_FACT)
  async deselectFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId } = payload;
        await this.environmentService.deselectFact(environmentId, userId);

        // Broadcast to all clients
        this.server.emit(ApertureEvents.FACT_DESELECTED, {
          userId,
          environmentId,
          origin: payload.origin,
        });

        return {};
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENVIRONMENT_CLEAR)
  async clearEnvironment(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId } = payload;
        const environment = await this.environmentService.findOne(
          environmentId,
          userId,
        );
        const factUids = environment.facts.map((fact) => fact.fact_uid);

        await this.environmentService.clearFacts(environmentId, userId);

        // Broadcast unload event with canonical payload shape.
        // Environment IDs are UUIDs, so avoid numeric coercion.
        this.broadcastFactsUnloaded(
          factUids,
          [],
          Number(userId),
          environment.id,
          payload.origin,
        );

        return { factUids };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENVIRONMENT_CLEAR_ALL)
  async clearAllEnvironments(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        await this.environmentService.clearAllEnvironments();
        return { success: true };
      },
      message,
      client,
    );
  }

  // Heartbeat
  @SubscribeMessage("relica.app/heartbeat")
  async heartbeat(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async () => {
        return {
          timestamp: Date.now(),
        };
      },
      message,
      client,
    );
  }

  // Helper method to broadcast facts loaded
  //
  // `origin` (#995) is passed straight through from the request payload.
  // Aperture never decides who caused a change, it only reports what the
  // caller declared. Undefined means only that no provenance was supplied;
  // legacy calls and actorless system cascades both omit it.
  broadcastFactsLoaded(
    facts: any[],
    userId: string,
    environmentId: string,
    origin?: EnvironmentChangeOrigin,
  ) {
    this.server.emit(ApertureEvents.LOADED_FACTS, {
      facts,
      userId,
      environmentId,
      origin,
    });
  }

  // Helper method to broadcast facts unloaded
  broadcastFactsUnloaded(
    factUids: number[],
    modelUids: number[],
    userId: number | string,
    environmentId: string,
    origin?: EnvironmentChangeOrigin,
  ) {
    this.server.emit(ApertureEvents.UNLOADED_FACTS, {
      factUids,
      modelUids,
      userId,
      environmentId,
      origin,
    });
  }

  // Helper method to broadcast entity unloaded
  broadcastEntityUnloaded(
    entityUid: number,
    userId: number | string,
    environmentId: string,
    origin?: EnvironmentChangeOrigin,
  ) {
    this.server.emit(ApertureEvents.UNLOADED_FACTS, {
      factUids: [], // No specific facts, entity was deleted
      modelUids: [entityUid],
      userId,
      environmentId,
      origin,
    });
  }

  // Search Operations
  @SubscribeMessage(ApertureActions.SEARCH_LOAD_TEXT)
  async searchLoadText(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, term, visibleCollections } = payload;

        // Get text search results from Archivist
        const searchResult = await this.archivistClient.textSearch(
          term,
          visibleCollections,
          true,
        );

        // Get or create default environment
        const environment = await this.environmentService.findDefaultForUser(
          userId.toString(),
        );

        // Filter facts to load (those matching the search term)
        const facts = searchResult.results?.facts || [];
        const factsToLoad = facts.filter(
          (fact: any) => fact.lh_object_name === term,
        );

        // Add facts to environment
        let updatedEnvironment = environment;
        if (factsToLoad.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            factsToLoad,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          factsToLoad,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: factsToLoad,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.SEARCH_LOAD_UID)
  async searchLoadUid(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, uid, visibleCollections } = payload;

        // Get UID search results from Archivist
        const searchResult = await this.archivistClient.uidSearch(
          uid,
          visibleCollections,
        );

        // Get or create default environment
        const environment = await this.environmentService.findDefaultForUser(
          userId.toString(),
        );

        // Filter facts to load (those matching the UID)
        const facts = searchResult.results?.facts || [];
        const factsToLoad = facts.filter(
          (fact: any) => fact.lh_object_uid === uid,
        );

        // Add facts to environment
        let updatedEnvironment = environment;
        if (factsToLoad.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            factsToLoad,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          factsToLoad,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: factsToLoad,
        };
      },
      message,
      client,
    );
  }

  // Specialization Operations
  @SubscribeMessage(ApertureActions.SPECIALIZATION_LOAD_FACT)
  async specializationLoadFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, uid, visibleCollections } =
          payload;

        // Get specialization fact from Archivist
        const result = await this.archivistClient.getSpecializationFact(
          userId,
          uid,
          visibleCollections,
        );

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.facts || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.SPECIALIZATION_LOAD)
  async specializationLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, uid, visibleCollections } = payload;

        // Get specialization hierarchy from Archivist
        const result = await this.archivistClient.getSpecializationHierarchy(
          uid,
          visibleCollections,
        );

        // Get environment
        const environment = environmentId
          ? await this.environmentService.findOne(
              environmentId,
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.facts || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  // Entity Operations
  @SubscribeMessage(ApertureActions.ENTITY_LOAD)
  async entityLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, entityUid, visibleCollections } =
          payload;
        const vc = visibleCollections || [];

        // Get environment
        const environment = environmentId
          ? await this.environmentService.findOne(
              environmentId,
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Get definitive facts for the entity
        const defResult = await this.archivistClient.getDefinitiveFacts(
          entityUid,
          vc,
        );

        // If there's a selected entity, get facts relating it to our entity
        let relatingFacts = [];
        if (environment.selectedEntityId) {
          const relResult = await this.archivistClient.getFactsRelatingEntities(
            entityUid,
            parseInt(environment.selectedEntityId),
            vc,
          );
          relatingFacts = relResult.facts || [];
        }

        // Combine all new facts
        const allNewFacts = [...defResult, ...relatingFacts];

        // Add facts to environment
        let updatedEnvironment = environment;
        if (allNewFacts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            allNewFacts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          allNewFacts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: allNewFacts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENTITY_UNLOAD)
  async entityUnload(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, uid } = payload;

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Find facts to remove (those where the entity is on either side)
        const factsToRemove = environment.facts.filter(
          (fact: any) =>
            fact.lh_object_uid === uid || fact.rh_object_uid === uid,
        );

        const factUidsToRemove = factsToRemove.map(
          (fact: any) => fact.fact_uid,
        );

        // Remove facts from environment
        const updatedEnvironment = await this.environmentService.removeFacts(
          environment.id,
          userId.toString(),
          factUidsToRemove,
        );

        // Find candidate model UIDs to remove (entities referenced in removed facts)
        const candidateModelUids = new Set<number>();
        factsToRemove.forEach((fact: any) => {
          candidateModelUids.add(fact.lh_object_uid);
          candidateModelUids.add(fact.rh_object_uid);
        });

        // Remove models from candidates if they're still referenced in remaining facts
        const remainingFacts = updatedEnvironment.facts;
        const finalModelUidsToRemove = Array.from(candidateModelUids).filter(
          (modelUid) => {
            return !remainingFacts.some(
              (fact: any) =>
                fact.lh_object_uid === modelUid ||
                fact.rh_object_uid === modelUid,
            );
          },
        );

        // Broadcast facts unloaded event
        this.broadcastFactsUnloaded(
          factUidsToRemove,
          finalModelUidsToRemove,
          userId,
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          factUidsRemoved: factUidsToRemove,
          modelUidsRemoved: finalModelUidsToRemove,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENTITY_LOAD_MULTIPLE)
  async entityLoadMultiple(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, visibleCollections } = payload;
        const entityUids = payload.entityUids || payload.uids;

        if (!Array.isArray(entityUids) || entityUids.length === 0) {
          throw new Error("entityUids must be a non-empty array");
        }

        // Get environment
        const environment = environmentId
          ? await this.environmentService.findOne(
              environmentId,
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Load each entity and collect all facts
        const allNewFacts = [];
        for (const entityUid of entityUids) {
          const result = await this.entityLoad(client, {
            payload: {
              userId,
              environmentId,
              entityUid,
              visibleCollections,
              origin: payload.origin,
            },
            id: message.id,
          });

          if (result.success && (result.data as any)?.facts) {
            allNewFacts.push(...(result.data as any).facts);
          }
        }

        // Deduplicate facts by fact_uid
        const uniqueFacts = Array.from(
          new Map(allNewFacts.map((fact) => [fact.fact_uid, fact])).values(),
        );

        // Get updated environment
        const updatedEnvironment = await this.environmentService.findOne(
          environment.id,
          userId.toString(),
        );

        return {
          environment: updatedEnvironment,
          facts: uniqueFacts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.ENTITY_UNLOAD_MULTIPLE)
  async entityUnloadMultiple(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, entityUids } = payload;

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Find all facts to remove (those where any entity is on either side)
        const factsToRemove = environment.facts.filter(
          (fact: any) =>
            entityUids.includes(fact.lh_object_uid) ||
            entityUids.includes(fact.rh_object_uid),
        );

        const factUidsToRemove = factsToRemove.map(
          (fact: any) => fact.fact_uid,
        );

        // Remove facts from environment
        const updatedEnvironment = await this.environmentService.removeFacts(
          environment.id,
          userId.toString(),
          factUidsToRemove,
        );

        // Find candidate model UIDs to remove
        const candidateModelUids = new Set<number>();
        factsToRemove.forEach((fact: any) => {
          candidateModelUids.add(fact.lh_object_uid);
          candidateModelUids.add(fact.rh_object_uid);
        });

        // Remove models from candidates if they're still referenced in remaining facts
        const remainingFacts = updatedEnvironment.facts;
        const finalModelUidsToRemove = Array.from(candidateModelUids).filter(
          (modelUid) => {
            return !remainingFacts.some(
              (fact: any) =>
                fact.lh_object_uid === modelUid ||
                fact.rh_object_uid === modelUid,
            );
          },
        );

        // Broadcast facts unloaded event
        this.broadcastFactsUnloaded(
          factUidsToRemove,
          finalModelUidsToRemove,
          userId,
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          factUidsRemoved: factUidsToRemove,
          modelUidsRemoved: finalModelUidsToRemove,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.LOAD_ALL_RELATED_FACTS)
  async loadAllRelatedFacts(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const result = await this.environmentService.loadAllRelatedFacts(
          payload.userId,
          payload.environmentId,
          payload.uid,
          payload.visibleCollections,
        );

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          result.facts,
          "" + payload.userId,
          payload.environmentId,
          payload.origin,
        );

        return result;
      },
      message,
      client,
    );
  }

  // Subtype Operations
  @SubscribeMessage(ApertureActions.SUBTYPE_LOAD)
  async subtypeLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, uid, visibleCollections } = payload;

        // Get subtypes from Archivist
        const result = await this.archivistClient.getSubtypes(
          uid,
          visibleCollections,
        );

        // Get environment
        const environment = environmentId
          ? await this.environmentService.findOne(
              environmentId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result;
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.SUBTYPE_LOAD_CONE)
  async subtypeLoadCone(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, uid, visibleCollections } = payload;

        // Get subtypes cone from Archivist
        const result = await this.archivistClient.getSubtypesCone(
          uid,
          visibleCollections,
        );

        // Get environment
        const environment = environmentId
          ? await this.environmentService.findOne(
              environmentId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result;
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.SUBTYPE_UNLOAD_CONE)
  async subtypeUnloadCone(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId, uid, visibleCollections } = payload;

        // Get subtypes cone from Archivist
        const result = await this.archivistClient.getSubtypesCone(
          uid,
          visibleCollections,
        );

        // Get environment
        const environment = environmentId
          ? await this.environmentService.findOne(
              environmentId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // This is a complex operation that requires recursive removal of subtype hierarchies
        // For now, we'll implement a simplified version that removes facts where the entity is the RH (parent)
        const factsToRemove = result;

        const factUidsToRemove = factsToRemove.map(
          (fact: any) => fact.fact_uid,
        );

        // Remove facts from environment
        const updatedEnvironment = await this.environmentService.removeFacts(
          environment.id,
          userId.toString(),
          factUidsToRemove,
        );

        // Find candidate model UIDs to remove
        const candidateModelUids = new Set<number>();
        factsToRemove.forEach((fact: any) => {
          candidateModelUids.add(fact.lh_object_uid);
          candidateModelUids.add(fact.rh_object_uid);
        });

        // Remove models from candidates if they're still referenced in remaining facts
        const remainingFacts = updatedEnvironment.facts;
        const finalModelUidsToRemove = Array.from(candidateModelUids).filter(
          (modelUid) => {
            return !remainingFacts.some(
              (fact: any) =>
                fact.lh_object_uid === modelUid ||
                fact.rh_object_uid === modelUid,
            );
          },
        );

        // Broadcast facts unloaded event
        this.broadcastFactsUnloaded(
          factUidsToRemove,
          finalModelUidsToRemove,
          userId,
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          factUidsRemoved: factUidsToRemove,
          modelUidsRemoved: finalModelUidsToRemove,
        };
      },
      message,
      client,
    );
  }

  // Classification Operations
  @SubscribeMessage(ApertureActions.CLASSIFICATION_LOAD)
  async classificationLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, entityUid, visibleCollections } =
          payload;

        // Get classified entities from Archivist
        const result = await this.archivistClient.getClassified(
          entityUid,
          visibleCollections,
        );

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.facts || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.CLASSIFICATION_LOAD_FACT)
  async classificationLoadFact(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, entityUid, visibleCollections } =
          payload;

        // Get classification fact from Archivist
        const result = await this.archivistClient.getClassificationFact(
          entityUid,
          visibleCollections,
        );

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.facts || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  // Composition Operations
  @SubscribeMessage(ApertureActions.COMPOSITION_LOAD)
  async compositionLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, entityUid, visibleCollections } = payload;

        // Get composition relationships from Archivist (1190 is composition relation type)
        const result = await this.archivistClient.getRecursiveRelations(
          entityUid,
          1190,
          visibleCollections,
        );

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.facts || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.COMPOSITION_LOAD_IN)
  async compositionLoadIn(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, entityUid, visibleCollections } = payload;

        // Get incoming composition relationships from Archivist (1190 is composition relation type)
        const result = await this.archivistClient.getRecursiveRelationsTo(
          entityUid,
          1190,
          visibleCollections,
        );

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.facts || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  // Connection Operations
  @SubscribeMessage(ApertureActions.CONNECTION_LOAD)
  async connectionLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, entityUid, visibleCollections } = payload;

        // Get connection relationships from Archivist (1487 is connection relation type)
        const result = await this.archivistClient.getRecursiveRelations(
          entityUid,
          1487,
          visibleCollections,
        );

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.facts || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.CONNECTION_LOAD_IN)
  async connectionLoadIn(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, entityUid, visibleCollections } = payload;

        // Get incoming connection relationships from Archivist (1487 is connection relation type)
        const result = await this.archivistClient.getRecursiveRelationsTo(
          entityUid,
          1487,
          visibleCollections,
        );

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.facts || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  // Relation Operations
  @SubscribeMessage(ApertureActions.RELATION_REQUIRED_ROLES_LOAD)
  async relationRequiredRolesLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, uid, visibleCollections } = payload;

        // Get required roles from Archivist
        const result = await this.archivistClient.getRequiredRoles(uid, visibleCollections);

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Add facts to environment
        const facts = result.data || [];
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  @SubscribeMessage(ApertureActions.RELATION_ROLE_PLAYERS_LOAD)
  async relationRolePlayersLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const { userId, environmentId: envId, uid, visibleCollections } = payload;

        // Get role players from Archivist
        const result = await this.archivistClient.getRolePlayers(uid, visibleCollections);

        // Get environment
        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        // Extract facts from the role player data structure (based on Clojure implementation)
        const data = result.data || [];
        const facts = [];

        for (const roleData of data) {
          if (roleData.requirement) facts.push(roleData.requirement);
          if (roleData.player) facts.push(roleData.player);
        }

        // Add facts to environment
        let updatedEnvironment = environment;
        if (facts.length > 0) {
          updatedEnvironment = await this.environmentService.addFacts(
            environment.id,
            userId.toString(),
            facts,
          );
        }

        // Broadcast facts loaded event
        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }

  // #948: load a single fact instance into the environment. Server re-fetches
  // the fact by uid with collection scoping — never trusts a client-supplied
  // fact payload.
  @SubscribeMessage(ApertureActions.RELATION_INSTANCE_LOAD)
  async relationInstanceLoad(
    @ConnectedSocket() client: Socket,
    @MessageBody() message: any,
  ) {
    return this.handleMessage(
      async (payload) => {
        const {
          userId,
          environmentId: envId,
          factUid,
          visibleCollections,
        } = payload;

        const fact = await this.archivistClient.getFact(
          factUid,
          visibleCollections || [],
        );

        // Presence must be keyed on a row field — the socket client resolves
        // a truthy {success, data: null} wrapper on misses (#937).
        if (!fact || !fact.fact_uid) {
          throw new Error(`Fact ${factUid} not found`);
        }

        const environment = envId
          ? await this.environmentService.findOne(
              envId.toString(),
              userId.toString(),
            )
          : await this.environmentService.findDefaultForUser(userId.toString());

        const facts = [fact];
        const updatedEnvironment = await this.environmentService.addFacts(
          environment.id,
          userId.toString(),
          facts,
        );

        this.broadcastFactsLoaded(
          facts,
          userId.toString(),
          environment.id,
          payload.origin,
        );

        return {
          environment: updatedEnvironment,
          facts: facts,
        };
      },
      message,
      client,
    );
  }
}
