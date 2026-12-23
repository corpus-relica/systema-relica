import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BaseWebSocketClient } from "./BaseWebSocketClient";
import {
  ClarityActions,
  DeleteScope,
  SUBMIT_UNCERTAIN_MESSAGE,
  type SubmitModelPayload,
  type SubmitModelResult,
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
import type { Uid } from "@relica/types";

export const SUBMIT_TIMEOUT_MS = 120_000;

@Injectable()
export class ClaritySocketClient extends BaseWebSocketClient {
  constructor(configService: ConfigService) {
    super(configService, "clarity", 3001);
  }

  async getModel(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = uid ? { uid, visibleCollections } : { visibleCollections };
    return this.sendRequestMessage(ClarityActions.MODEL_GET, payload);
  }

  async getModelBatch(uids: Uid[], visibleCollections: Uid[]): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(ClarityActions.MODEL_GET_BATCH, payload);
  }

  async getKindModel(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(ClarityActions.KIND_GET, payload);
  }

  async getIndividualModel(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(ClarityActions.INDIVIDUAL_GET, payload);
  }

  async getName(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(ClarityActions.NAME_GET, payload);
  }

  async getNamesBatch(uids: Uid[], visibleCollections: Uid[]): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(ClarityActions.NAME_GET_BATCH, payload);
  }

  async getDefinition(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(ClarityActions.DEFINITION_GET, payload);
  }

  async getDefinitionsBatch(
    uids: Uid[],
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.DEFINITION_GET_BATCH,
      payload,
    );
  }

  async getClassifiedModels(uid: Uid, visibleCollections: Uid[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.GET_CLASSIFIED_MODELS,
      payload,
    );
  }

  async getLocationInTimeModel(
    uid: Uid,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.LOCATION_IN_TIME_GET,
      payload,
    );
  }

  /**
   * Answers the facts a model would write, writing nothing. Things are named
   * from these collections.
   */
  async previewModel(model: any, visibleCollections: Uid[]): Promise<any> {
    const payload = { model, visibleCollections };
    return this.sendRequestMessage(ClarityActions.PREVIEW_MODEL, payload);
  }

  /** Writes facts a preview answered, if the caller may. */
  async persistFacts(
    facts: any[],
    callerScope: DeleteScope,
    options?: any,
  ): Promise<any> {
    const payload = { facts, options, callerScope };
    return this.sendRequestMessage(ClarityActions.PERSIST_FACTS, payload);
  }

  /**
   * Previews, checks and writes one payload, if the caller may. Refuses at
   * once when Clarity2 isn't connected. With no answer in time the outcome is
   * `uncertain`.
   */
  async submitModel(payload: SubmitModelPayload): Promise<SubmitModelResult> {
    if (!this.isConnected()) {
      throw new Error(
        "Clarity isn't connected; nothing was written. Try again.",
      );
    }
    try {
      return await this.sendRequestMessage(
        ClarityActions.SUBMIT_MODEL,
        payload,
        SUBMIT_TIMEOUT_MS,
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith("Request timeout")
      ) {
        return {
          success: false,
          outcome: "uncertain",
          message: SUBMIT_UNCERTAIN_MESSAGE,
        };
      }
      throw error;
    }
  }

  async fetchPull(
    rootUid: Uid,
    spec: any,
    visibleCollections: Uid[],
  ): Promise<any> {
    const payload = { rootUid, spec, visibleCollections };
    return this.sendRequestMessage(ClarityActions.PULL_FETCH, payload);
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

  /** Writes what a modelling session defines, if the caller may. */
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
