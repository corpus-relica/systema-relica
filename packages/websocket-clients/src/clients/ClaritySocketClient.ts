import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BaseWebSocketClient } from "./BaseWebSocketClient";
import { ClarityActions } from "@relica/websocket-contracts";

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

  async getModelBatch(uids: string[], visibleCollections: number[]): Promise<any> {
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

  async getIndividualModel(uid: string, visibleCollections: number[]): Promise<any> {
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

  async getNamesBatch(uids: number[], visibleCollections: number[]): Promise<any> {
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

  async getDefinitionsBatch(uids: number[], visibleCollections: number[]): Promise<any> {
    const payload = { uids, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.DEFINITION_GET_BATCH,
      payload
    );
  }

  // =====================================================
  // CLASSIFICATION OPERATIONS
  // =====================================================

  async getClassifiedModels(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.GET_CLASSIFIED_MODELS,
      payload
    );
  }

  // =====================================================
  // TEMPORAL MODEL OPERATIONS
  // =====================================================

  async getLocationInTimeModel(uid: number, visibleCollections: number[]): Promise<any> {
    const payload = { uid, visibleCollections };
    return this.sendRequestMessage(
      ClarityActions.LOCATION_IN_TIME_GET,
      payload
    );
  }

  // =====================================================
  // MODELLING OPERATIONS (Phase 1 - Foundation)
  // =====================================================

  async previewModel(model: any): Promise<any> {
    const payload = { model };
    return this.sendRequestMessage(ClarityActions.PREVIEW_MODEL, payload);
  }

  async createModel(model: any, options?: any): Promise<any> {
    const payload = { model, options };
    return this.sendRequestMessage(ClarityActions.CREATE_MODEL, payload);
  }

  async persistFacts(facts: any[], options?: any): Promise<any> {
    const payload = { facts, options };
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
  async persistDrafts(drafts: any[]): Promise<any> {
    return this.sendRequestMessage(ClarityActions.PERSIST_DRAFTS, {
      drafts,
    });
  }

  // =====================================================
  // WORKFLOW OPERATIONS (Reflex integration)
  // =====================================================

  async listWorkflows(): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_LIST, {});
  }

  async getWorkflowState(): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_STATE, {});
  }

  async initWorkflow(workflowId: string): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_INIT, { workflowId });
  }

  async incrementWorkflowStep(workflowId: string): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_INCREMENT, { workflowId });
  }

  async decrementWorkflowStep(workflowId: string): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_DECREMENT, { workflowId });
  }

  async setWorkflowValue(key: string, value: string): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_SET_VALUE, { key, value });
  }

  async setWorkflowKGValue(key: string, uid: number, value: string): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_SET_KG_VALUE, { key, uid, value });
  }

  async validateWorkflow(): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_VALIDATE, {});
  }

  async finalizeWorkflow(): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_FINALIZE, {});
  }

  async popWorkflow(): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_POP, {});
  }

  async branchWorkflow(fieldId: string, workflowId: string): Promise<any> {
    return this.sendRequestMessage(ClarityActions.WORKFLOW_BRANCH, { fieldId, workflowId });
  }

  // =====================================================
  // SESSION OPERATIONS (SCION.core + DraftModel)
  // =====================================================

  async sessionInit(
    procedureId: string,
    initialContext?: Record<string, any>,
    visibleCollections?: number[],
  ): Promise<any> {
    return this.sendRequestMessage(ClarityActions.SESSION_INIT, {
      procedureId,
      initialContext,
      visibleCollections,
    });
  }

  async sessionEvent(sessionId: string, event: any): Promise<any> {
    return this.sendRequestMessage(ClarityActions.SESSION_EVENT, {
      sessionId,
      event,
    });
  }

  async sessionCommit(
    sessionId: string,
    collectionUid: number,
    collectionName: string,
  ): Promise<any> {
    return this.sendRequestMessage(ClarityActions.SESSION_COMMIT, {
      sessionId,
      collectionUid,
      collectionName,
    });
  }

  async sessionAbort(sessionId: string): Promise<any> {
    return this.sendRequestMessage(ClarityActions.SESSION_ABORT, {
      sessionId,
    });
  }
}
