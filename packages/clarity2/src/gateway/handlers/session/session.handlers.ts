import { Injectable, Inject, Logger } from '@nestjs/common';
import { Socket } from 'socket.io';
import { MODELLING_RUNTIME } from '../../../workflow/session/modelling-runtime.provider';
import { ModellingRuntime } from '../../../workflow/session/modelling-runtime';
import { ArchivistService } from '../../../foundation/core/archivist/archivist.service';
import type {
  SessionInitRequest,
  SessionInitResponse,
  SessionEventRequest,
  SessionEventResponse,
  SessionCommitRequest,
  SessionCommitResponse,
  SessionAbortRequest,
  SessionAbortResponse,
} from '@relica/websocket-contracts';

/**
 * Extract payload from WebSocket message.
 * BaseWebSocketClient wraps data as { id, type, service, action, payload: {...} }
 * but direct calls may pass data at the top level.
 */
function p(message: any): any {
  return message?.payload || message || {};
}

@Injectable()
export class SessionHandlers {
  private readonly logger = new Logger(SessionHandlers.name);

  constructor(
    @Inject(MODELLING_RUNTIME)
    private readonly runtime: ModellingRuntime,
    private readonly archivistService: ArchivistService,
  ) {}

  async handleSessionInit(
    _client: Socket,
    message: any,
  ): Promise<SessionInitResponse | { error: string }> {
    try {
      const { procedureId, initialContext } = p(message) as SessionInitRequest;

      const result = await this.runtime.init(procedureId, initialContext);

      return {
        sessionId: result.sessionId,
        viewModel: result.viewModel,
      };
    } catch (error) {
      this.logger.error('Failed to init session', error);
      return { error: error.message };
    }
  }

  async handleSessionEvent(
    _client: Socket,
    message: any,
  ): Promise<SessionEventResponse | { error: string }> {
    try {
      const { sessionId, event } = p(message) as SessionEventRequest;

      const viewModel = await this.runtime.apply(sessionId, event);

      return { sessionId, viewModel };
    } catch (error) {
      this.logger.error('Failed to apply session event', error);
      return { error: error.message };
    }
  }

  async handleSessionCommit(
    _client: Socket,
    message: any,
  ): Promise<SessionCommitResponse | { error: string }> {
    try {
      const { sessionId, collectionUid, collectionName } = p(
        message,
      ) as SessionCommitRequest;

      // Snapshot draft facts first. The runtime session stays alive until
      // persistence succeeds so the user can recover from commit failures.
      const draftFacts = await this.runtime.getDraftFacts(sessionId);

      // Remap negative draft UIDs to 1-99 range (Archivist placeholder range)
      const uidMap = new Map<number, number>();
      let nextPlaceholder = 1;
      for (const f of draftFacts) {
        for (const uid of [f.lh_object_uid, f.rh_object_uid]) {
          if (uid < 0 && !uidMap.has(uid)) {
            if (nextPlaceholder > 99) {
              throw new Error(
                `Too many draft entities (${nextPlaceholder}) — placeholder UID range 1-99 exceeded`,
              );
            }
            uidMap.set(uid, nextPlaceholder++);
          }
        }
      }
      const remapUid = (uid: number) => uidMap.get(uid) ?? uid;

      // Map DraftFact[] → fact batch for Archivist
      const factsToCreate = draftFacts.map((f: any) => ({
        lh_object_uid: remapUid(f.lh_object_uid),
        lh_object_name: f.lh_object_name,
        rel_type_uid: f.rel_type_uid,
        rel_type_name: f.rel_type_name,
        rh_object_uid: remapUid(f.rh_object_uid),
        rh_object_name: f.rh_object_name,
        partial_definition: f.partial_definition,
        full_definition: f.full_definition,
        collection_uid: collectionUid,
        collection_name: collectionName,
      }));

      const result = await this.archivistService.createFactBatch(factsToCreate);

      await this.runtime.commit(
        sessionId,
        collectionUid,
        collectionName,
      );

      return {
        sessionId,
        persistedFacts: result?.facts ?? [],
      };
    } catch (error) {
      this.logger.error('Failed to commit session', error);
      return { sessionId: p(message)?.sessionId, error: error.message };
    }
  }

  async handleSessionAbort(
    _client: Socket,
    message: any,
  ): Promise<SessionAbortResponse | { error: string }> {
    try {
      const { sessionId } = p(message) as SessionAbortRequest;

      this.runtime.abort(sessionId);

      return { sessionId };
    } catch (error) {
      this.logger.error('Failed to abort session', error);
      return { error: error.message };
    }
  }
}
