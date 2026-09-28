import { Injectable, Inject, Logger } from '@nestjs/common';
import { Socket } from 'socket.io';
import { MODELLING_RUNTIME } from '../../../workflow/session/modelling-runtime.provider';
import { ModellingRuntime } from '../../../workflow/session/modelling-runtime';
import { ArchivistService } from '../../../foundation/core/archivist/archivist.service';
import type { DraftFact } from '@relica/types';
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

// ---------------------------------------------------------------------------
// Pure mapping function — exported for testing
// ---------------------------------------------------------------------------

/**
 * Map DraftFact[] to the shape Archivist's batch endpoint expects.
 *
 * Strips draft-only fields (draftId, createdByFrameId) and rewrites negative
 * draft UIDs to real UIDs using the provided mapping. Injects collection info.
 */
export function mapDraftFactsToFacts(
  draftFacts: DraftFact[],
  uidMap: Map<number, number>,
  collectionUid: number,
  collectionName: string,
  author?: string,
) {
  const remap = (uid: number) => uidMap.get(uid) ?? uid;

  return draftFacts.map((f) => ({
    lh_object_uid: remap(f.lh_object_uid),
    lh_object_name: f.lh_object_name,
    rel_type_uid: f.rel_type_uid,
    rel_type_name: f.rel_type_name,
    rh_object_uid: remap(f.rh_object_uid),
    rh_object_name: f.rh_object_name,
    partial_definition: f.partial_definition,
    full_definition: (f as any).full_definition,
    collection_uid: collectionUid,
    collection_name: collectionName,
    ...(author ? { author } : {}),
  }));
}

/**
 * Collect unique negative (draft) UIDs from a set of facts.
 */
export function collectDraftUids(facts: DraftFact[]): number[] {
  const seen = new Set<number>();
  for (const f of facts) {
    if (f.lh_object_uid < 0) seen.add(f.lh_object_uid);
    if (f.rh_object_uid < 0) seen.add(f.rh_object_uid);
  }
  return Array.from(seen);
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
      const { sessionId, collectionUid, collectionName, callerScope, author } =
        p(message) as SessionCommitRequest;

      // 1. Validate draft subgraph before attempting persist
      const validationIssues = this.runtime.validateSession(sessionId);
      if (validationIssues.length > 0) {
        return {
          sessionId,
          error: `Validation failed: ${validationIssues.map((i) => i.message).join('; ')}`,
          persistedFacts: [],
        };
      }

      // 2. Snapshot draft facts — session stays alive until persistence succeeds
      const draftFacts = await this.runtime.getDraftFacts(sessionId);

      // 3. Allocate real UIDs for all draft entities
      const draftUids = collectDraftUids(draftFacts as unknown as DraftFact[]);
      const uidMap = new Map<number, number>();

      if (draftUids.length > 0) {
        const realUids = await this.archivistService.allocateUIDs(draftUids.length);
        for (let i = 0; i < draftUids.length; i++) {
          uidMap.set(draftUids[i], realUids[i]);
        }
      }

      // 4. Map DraftFact[] → Archivist batch shape with real UIDs
      const factsToCreate = mapDraftFactsToFacts(
        draftFacts as unknown as DraftFact[],
        uidMap,
        collectionUid,
        collectionName,
        author,
      );

      // 5. Persist to Archivist, which decides from Portal's description of
      //    the caller where they may write (#1102)
      const result = await this.archivistService.createFactBatch(
        factsToCreate,
        callerScope,
      );

      // 6. Transition session to committed and clean up
      await this.runtime.commit(sessionId, collectionUid, collectionName);

      // 7. Build uidMap as plain object for the response
      const uidMapObj: Record<number, number> = {};
      for (const [draft, real] of uidMap) {
        uidMapObj[draft] = real;
      }

      return {
        sessionId,
        persistedFacts: result?.facts ?? [],
        uidMap: Object.keys(uidMapObj).length > 0 ? uidMapObj : undefined,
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
