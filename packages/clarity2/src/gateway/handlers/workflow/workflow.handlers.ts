import { Injectable, Logger } from '@nestjs/common';
import { Socket } from 'socket.io';
import { WorkflowSessionService } from '../../../workflow/services/workflow-session.service';

/**
 * Extract payload from WebSocket message.
 * BaseWebSocketClient wraps data as { id, type, service, action, payload: {...} }
 * but direct calls may pass data at the top level.
 */
function p(message: any): any {
  return message?.payload || message || {};
}

@Injectable()
export class WorkflowHandlers {
  private readonly logger = new Logger(WorkflowHandlers.name);

  constructor(
    private readonly workflowService: WorkflowSessionService,
  ) {}

  async handleWorkflowList(_client: Socket, _message: any): Promise<any> {
    try {
      return this.workflowService.listWorkflows();
    } catch (error) {
      this.logger.error('Failed to list workflows', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowState(_client: Socket, _message: any): Promise<any> {
    try {
      return this.workflowService.getState();
    } catch (error) {
      this.logger.error('Failed to get workflow state', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowInit(_client: Socket, message: any): Promise<any> {
    try {
      const { workflowId } = p(message);
      return await this.workflowService.initWorkflow(workflowId);
    } catch (error) {
      this.logger.error('Failed to init workflow', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowIncrement(_client: Socket, message: any): Promise<any> {
    try {
      const { workflowId } = p(message);
      return await this.workflowService.incrementStep(workflowId);
    } catch (error) {
      this.logger.error('Failed to increment workflow', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowDecrement(_client: Socket, message: any): Promise<any> {
    try {
      const { workflowId } = p(message);
      return await this.workflowService.decrementStep(workflowId);
    } catch (error) {
      this.logger.error('Failed to decrement workflow', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowSetValue(_client: Socket, message: any): Promise<any> {
    try {
      const { key, value } = p(message);
      return this.workflowService.setValue(key, value);
    } catch (error) {
      this.logger.error('Failed to set workflow value', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowSetKGValue(_client: Socket, message: any): Promise<any> {
    try {
      const { key, uid, value } = p(message);
      return this.workflowService.setKGValue(key, uid, value);
    } catch (error) {
      this.logger.error('Failed to set workflow KG value', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowValidate(_client: Socket, _message: any): Promise<any> {
    try {
      return this.workflowService.validate();
    } catch (error) {
      this.logger.error('Failed to validate workflow', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowFinalize(_client: Socket, _message: any): Promise<any> {
    try {
      return await this.workflowService.finalize();
    } catch (error) {
      this.logger.error('Failed to finalize workflow', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowPop(_client: Socket, _message: any): Promise<any> {
    try {
      return this.workflowService.pop();
    } catch (error) {
      this.logger.error('Failed to pop workflow', error);
      return { success: false, error: { message: error.message } };
    }
  }

  async handleWorkflowBranch(_client: Socket, message: any): Promise<any> {
    try {
      const { fieldId, workflowId } = p(message);
      return this.workflowService.branch(fieldId, workflowId);
    } catch (error) {
      this.logger.error('Failed to branch workflow', error);
      return { success: false, error: { message: error.message } };
    }
  }
}
