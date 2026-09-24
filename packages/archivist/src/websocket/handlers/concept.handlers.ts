import { Injectable } from '@nestjs/common';
import { Socket, Server } from 'socket.io';
import { ConceptService } from '../../concept/concept.service';
import { ConceptMessage, WsResponse } from '../types/websocket.types';
import {
  ConceptBatchDeleteMessage,
  ConceptDeleteMessage,
  ConceptEvents,
} from '@relica/websocket-contracts';
import { requireDeleteScope } from '../../fact/delete-access';

@Injectable()
export class ConceptHandlers {
  private server: Server;

  constructor(private readonly conceptService: ConceptService) {}

  setServer(server: Server): void {
    this.server = server;
  }

  async handleConceptGet(
    data: ConceptMessage,
    client: Socket,
  ): Promise<WsResponse> {
    try {
      // getConcept method doesn't exist - returning empty result
      const result = null;
      return {
        event: 'concept:retrieved',
        data: result,
      };
    } catch (error) {
      return {
        event: 'concept:error',
        data: { message: error.message },
      };
    }
  }

  async handleConceptCreate(
    data: ConceptMessage,
    client: Socket,
  ): Promise<WsResponse> {
    try {
      // createConcept method doesn't exist - returning success stub
      const result = { success: true, message: 'Create not implemented' };
      return {
        event: 'concept:created',
        data: result,
      };
    } catch (error) {
      return {
        event: 'concept:error',
        data: { message: error.message },
      };
    }
  }

  async handleConceptUpdate(
    data: ConceptMessage,
    client: Socket,
  ): Promise<WsResponse> {
    try {
      // updateConcept method doesn't exist - returning success stub
      const result = { success: true, message: 'Update not implemented' };
      return {
        event: 'concept:updated',
        data: result,
      };
    } catch (error) {
      return {
        event: 'concept:error',
        data: { message: error.message },
      };
    }
  }

  // Delete handlers let errors propagate: the gateway's handleMessage turns a
  // throw into a failed response. Catching here would report a refused or
  // failed delete to Portal as a success (#1045).
  async handleConceptDelete(
    data: ConceptDeleteMessage,
    client: Socket,
  ): Promise<WsResponse> {
    const result = await this.conceptService.deleteEntity(
      data.uid,
      requireDeleteScope(data),
    );

    // Broadcast entity deletion event to all connected clients (other services)
    if (this.server) {
      this.server.emit(ConceptEvents.DELETED, {
        uid: data.uid,
        deletedEntity: result,
        timestamp: Date.now(),
      });
    }

    return {
      event: 'concept:deleted',
      data: { uid: data.uid, success: true },
    };
  }

  async handleConceptsDelete(
    data: ConceptBatchDeleteMessage,
    client: Socket,
  ): Promise<WsResponse> {
    const results = await this.conceptService.deleteEntities(
      data.uids,
      requireDeleteScope(data),
    );

    // Broadcast entity deletion event to all connected clients (other services)
    if (this.server) {
      this.server.emit(ConceptEvents.DELETED, {
        uids: data.uids,
        deletedEntities: results,
        timestamp: Date.now(),
      });
    }

    return {
      event: 'concepts:deleted',
      data: { uids: data.uids, success: true },
    };
  }
}
