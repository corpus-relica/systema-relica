import { Injectable, Logger } from '@nestjs/common';
import { ClaritySocketClient } from '@relica/websocket-clients';

@Injectable()
export class ModellingService {
  private readonly logger = new Logger(ModellingService.name);

  constructor(private readonly clarityClient: ClaritySocketClient) {}

  async listWorkflows(): Promise<any> {
    try {
      return await this.clarityClient.listWorkflows();
    } catch (error) {
      this.logger.error('Failed to list workflows', error);
      throw error;
    }
  }

  async getWorkflowState(): Promise<any> {
    try {
      return await this.clarityClient.getWorkflowState();
    } catch (error) {
      this.logger.error('Failed to get workflow state', error);
      throw error;
    }
  }

  async initWorkflow(workflowId: string): Promise<any> {
    try {
      return await this.clarityClient.initWorkflow(workflowId);
    } catch (error) {
      this.logger.error(`Failed to init workflow ${workflowId}`, error);
      throw error;
    }
  }

  async incrementStep(workflowId: string): Promise<any> {
    try {
      return await this.clarityClient.incrementWorkflowStep(workflowId);
    } catch (error) {
      this.logger.error(`Failed to increment workflow ${workflowId}`, error);
      throw error;
    }
  }

  async decrementStep(workflowId: string): Promise<any> {
    try {
      return await this.clarityClient.decrementWorkflowStep(workflowId);
    } catch (error) {
      this.logger.error(`Failed to decrement workflow ${workflowId}`, error);
      throw error;
    }
  }

  async setValue(key: string, value: string): Promise<any> {
    try {
      return await this.clarityClient.setWorkflowValue(key, value);
    } catch (error) {
      this.logger.error(`Failed to set workflow value ${key}`, error);
      throw error;
    }
  }

  async setKGValue(key: string, uid: number, value: string): Promise<any> {
    try {
      return await this.clarityClient.setWorkflowKGValue(key, uid, value);
    } catch (error) {
      this.logger.error(`Failed to set workflow KG value ${key}`, error);
      throw error;
    }
  }

  async validate(): Promise<any> {
    try {
      return await this.clarityClient.validateWorkflow();
    } catch (error) {
      this.logger.error('Failed to validate workflow', error);
      throw error;
    }
  }

  async finalize(): Promise<any> {
    try {
      return await this.clarityClient.finalizeWorkflow();
    } catch (error) {
      this.logger.error('Failed to finalize workflow', error);
      throw error;
    }
  }

  async pop(): Promise<any> {
    try {
      return await this.clarityClient.popWorkflow();
    } catch (error) {
      this.logger.error('Failed to pop workflow', error);
      throw error;
    }
  }

  async branch(fieldId: string, workflowId: string): Promise<any> {
    try {
      return await this.clarityClient.branchWorkflow(fieldId, workflowId);
    } catch (error) {
      this.logger.error(`Failed to branch workflow ${workflowId}`, error);
      throw error;
    }
  }
}
