import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BaseWebSocketClient } from "./BaseWebSocketClient";
import {
  ClarityActions,
  DeleteScope,
  type ClientSessionEvent,
  type SessionAbortResponse,
  type SessionCaller,
  type SessionCommitForward,
  type SessionCommitResponse,
  type SessionEventResponse,
  type SessionGetResponse,
  type SessionInitResponse,
  type SessionListProceduresResponse,
  type SessionListResponse,
  type SessionPrefill,
} from "@relica/websocket-contracts";

@Injectable()
export class ClaritySocketClient extends BaseWebSocketClient {
  constructor(configService: ConfigService) {
    super(configService, "clarity", 3001);
  }

  // ClaritySocketClient doesn't need service-specific event handlers

  // =====================================================
  // MODEL OPERATIONS
  // =====================================================

  async getModel(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = uid ? { uid, visibleCollections } : { visibleCollections };
    return this.sendRequestMessage(ClarityActions.MODEL_GET, payload);
  }

  async getModelBatch(
    uids: string[],
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(ClarityActions.MODEL_GET_BATCH, payload);
  }

  // =====================================================
  // KIND OPERATIONS
  // =====================================================

  async getKindModel(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(ClarityActions.KIND_GET, payload);
  }

  // =====================================================
  // INDIVIDUAL OPERATIONS
  // =====================================================

  async getIndividualModel(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(ClarityActions.INDIVIDUAL_GET, payload);
  }

  // =====================================================
  // NAME OPERATIONS
  // =====================================================

  async getName(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(ClarityActions.NAME_GET, payload);
  }

  async getNamesBatch(
    uids: number[],
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(ClarityActions.NAME_GET_BATCH, payload);
  }

  // =====================================================
  // DEFINITION OPERATIONS
  // =====================================================

  async getDefinition(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(ClarityActions.DEFINITION_GET, payload);
  }

  async getDefinitionsBatch(
    uids: number[],
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.DEFINITION_GET_BATCH,
      payload,
    );
  }

  // =====================================================
  // CLASSIFICATION OPERATIONS
  // =====================================================

  async getClassifiedModels(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.GET_CLASSIFIED_MODELS,
      payload,
    );
  }

  // =====================================================
  // TEMPORAL MODEL OPERATIONS
  // =====================================================

  async getLocationInTimeModel(
    uid: number,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.LOCATION_IN_TIME_GET,
      payload,
    );
  }

  // =====================================================
  // MODELLING OPERATIONS (Phase 1 - Foundation)
  // =====================================================

  // visibleCollections: the caller's collections from the session, which the
  // writers use to look up entity names (#1103). Never a client's claim.
  async previewModel(model: any, visibleCollections: number[]): Promise<any> {
    const payload = { model, visibleCollections };
    return this.sendRequestMessage(ClarityActions.PREVIEW_MODEL, payload);
  }

  // callerScope: Portal's description of the caller, which Clarity2 hands
  // on to Archivist with the facts (#1102).
  async persistFacts(
    facts: any[],
    callerScope: DeleteScope,
    options?: any,
  ): Promise<any> {
    const payload = { facts, options, callerScope };
    return this.sendRequestMessage(ClarityActions.PERSIST_FACTS, payload);
  }

  async fetchPull(
    rootUid: number,
    spec: any,
    visibleCollections: number[],
  ): Promise<any> {
    const payload = { rootUid, spec, visibleCollections };
    return this.sendRequestMessage(ClarityActions.PULL_FETCH, payload);
  }

  async scaffoldFacts(spec: any, payload: any, options?: any): Promise<any> {
    const message = { spec, payload, options };
    return this.sendRequestMessage(ClarityActions.SCAFFOLD_FACTS, message);
  }

  /**
   * Persist fact drafts from scaffold operation using Push API
   * (saves facts to database with upsert logic)
   * @param drafts Array of fact drafts to persist
   * @returns Object with created, updated, and failed facts
   */
  async persistDrafts(drafts: any[], callerScope: DeleteScope): Promise<any> {
    return this.sendRequestMessage(ClarityActions.PERSIST_DRAFTS, {
      drafts,
      callerScope,
    });
  }

  // =====================================================
  // MODELLING SESSIONS (#1157)
  // =====================================================
  // `caller` is Portal's description of who is asking and what they may read
  // (#990, #1159), taken from the session, never from a client.

  async sessionInit(
    procedureId: string,
    prefill: SessionPrefill | undefined,
    caller: SessionCaller,
  ): Promise<SessionInitResponse> {
    return this.sendRequestMessage(ClarityActions.SESSION_INIT, {
      procedureId,
      prefill,
      ...caller,
    });
  }

  async sessionEvent(
    sessionId: string,
    event: ClientSessionEvent,
    caller: SessionCaller,
  ): Promise<SessionEventResponse> {
    return this.sendRequestMessage(ClarityActions.SESSION_EVENT, {
      sessionId,
      event,
      ...caller,
    });
  }

  async sessionGet(
    sessionId: string,
    caller: SessionCaller,
  ): Promise<SessionGetResponse> {
    return this.sendRequestMessage(ClarityActions.SESSION_GET, {
      sessionId,
      ...caller,
    });
  }

  async sessionList(caller: SessionCaller): Promise<SessionListResponse> {
    return this.sendRequestMessage(ClarityActions.SESSION_LIST, { ...caller });
  }

  async sessionListProcedures(): Promise<SessionListProceduresResponse> {
    return this.sendRequestMessage(ClarityActions.SESSION_LIST_PROCEDURES, {});
  }

  // callerScope and author come from Portal's session (#1102).
  async sessionCommit(
    forward: SessionCommitForward,
  ): Promise<SessionCommitResponse> {
    return this.sendRequestMessage(ClarityActions.SESSION_COMMIT, forward);
  }

  async sessionAbort(
    sessionId: string,
    caller: SessionCaller,
  ): Promise<SessionAbortResponse> {
    return this.sendRequestMessage(ClarityActions.SESSION_ABORT, {
      sessionId,
      ...caller,
    });
  }
}
