import { Injectable, Logger } from '@nestjs/common';
import {
  createEngine,
  ReflexEngine,
} from '@corpus-relica/reflex';
import { Fact } from '@relica/types';
import {
  ViewfinderWorkflowState,
  WorkflowStatus,
  GellishStepSpec,
} from '../types/workflow.types';
import { GellishWorkflowAgent } from '../agent/gellish-workflow-agent';
import { WorkflowRegistryProvider } from './workflow-registry.provider';
import { WorkflowStateMapper } from './workflow-state-mapper';
import { TempUIDManager } from '../facts/uid-manager';
import { ArchivistService } from '../../foundation/core/archivist/archivist.service';

/**
 * WorkflowSessionService — Central state manager for workflow sessions.
 *
 * Single active session (matches old system's single-user model).
 * Manages the Reflex engine lifecycle and maps between the engine
 * state and the Viewfinder-facing API.
 */
@Injectable()
export class WorkflowSessionService {
  private readonly logger = new Logger(WorkflowSessionService.name);

  // Active session state
  private engine: ReflexEngine | null = null;
  private agent: GellishWorkflowAgent | null = null;
  private workflowId: string | null = null;
  private status: WorkflowStatus = WorkflowStatus.NOT_STARTED;
  private context: Record<string, { uid: number; value: string }> = {};
  private inputHistory: Map<
    string,
    Map<string, { uid: number; value: string }>
  > = new Map();
  private uidManager = new TempUIDManager();

  constructor(
    private readonly registryProvider: WorkflowRegistryProvider,
    private readonly stateMapper: WorkflowStateMapper,
    private readonly archivistService: ArchivistService,
  ) {}

  // -------------------------------------------------------------------------
  // Public API (maps to old CCClient endpoints)
  // -------------------------------------------------------------------------

  /**
   * GET /modelling/workflows
   */
  listWorkflows(): Record<string, any> {
    return this.registryProvider.listWorkflows();
  }

  /**
   * GET /modelling/state
   */
  getState(): ViewfinderWorkflowState {
    return this.stateMapper.mapToViewfinderState(
      this.engine,
      this.agent,
      this.workflowId,
      this.status,
      this.context,
    );
  }

  /**
   * GET /modelling/workflow/init/:id
   */
  async initWorkflow(id: string): Promise<ViewfinderWorkflowState> {
    this.logger.log(`Initializing workflow: ${id}`);

    const registry = this.registryProvider.getRegistry();
    const workflow = registry.get(id);
    if (!workflow) {
      throw new Error(`Unknown workflow: ${id}`);
    }

    // Reset state
    this.uidManager.reset();
    this.agent = new GellishWorkflowAgent();
    this.engine = createEngine(registry, this.agent);
    this.workflowId = id;
    this.status = WorkflowStatus.IN_PROGRESS;
    this.inputHistory = new Map();
    this.context = {};

    // Initialize context with temp UIDs for fields in this workflow's steps
    const stepNodeIds = this.getStepNodeIds(workflow);
    for (const nodeId of stepNodeIds) {
      const node = workflow.nodes[nodeId];
      const spec = node?.spec as unknown as GellishStepSpec;
      if (spec?.fieldSources) {
        for (const field of spec.fieldSources) {
          if (!this.context[field.field]) {
            this.context[field.field] = {
              uid: this.uidManager.getNextUID(),
              value: '',
            };
          }
        }
      }
    }

    // Init engine and step to first node (suspends)
    await this.engine.init(id);
    await this.engine.step(); // suspends at first node

    return this.getState();
  }

  /**
   * GET /modelling/workflow/setValue/:key/:value
   */
  setValue(key: string, value: string): ViewfinderWorkflowState {
    if (!this.agent || !this.engine) {
      throw new Error('No active workflow session');
    }

    // Update context
    if (this.context[key]) {
      this.context[key].value = value;
    } else {
      this.context[key] = { uid: this.uidManager.getNextUID(), value };
    }

    // Buffer in agent
    this.agent.setInput(key, { ...this.context[key] });

    // Track input history for current step
    this.trackInput(key, this.context[key]);

    return this.getState();
  }

  /**
   * GET /modelling/workflow/setKGValue/:key/:uid/:value
   */
  setKGValue(
    key: string,
    uid: number,
    value: string,
  ): ViewfinderWorkflowState {
    if (!this.agent || !this.engine) {
      throw new Error('No active workflow session');
    }

    // Update context with real UID from knowledge graph
    this.context[key] = { uid, value };

    // Buffer in agent
    this.agent.setInput(key, { uid, value });

    // Track input history
    this.trackInput(key, { uid, value });

    return this.getState();
  }

  /**
   * GET /modelling/workflow/increment/:id
   */
  async incrementStep(id: string): Promise<ViewfinderWorkflowState> {
    if (!this.agent || !this.engine) {
      throw new Error('No active workflow session');
    }

    this.logger.log(`Incrementing workflow step: ${id}`);

    // Request advance and step engine
    this.agent.requestAdvance();
    await this.engine.step(); // agent advances

    // Step again — agent suspends at next node (or completes at terminal)
    const result = await this.engine.step();

    if (result.status === 'completed') {
      // Engine completed — we're at the terminal
      // Don't change status yet; wait for validate/finalize
    }

    return this.getState();
  }

  /**
   * GET /modelling/workflow/decrement/:id
   *
   * Replay approach: re-init engine and replay inputs up to step N-1.
   */
  async decrementStep(id: string): Promise<ViewfinderWorkflowState> {
    if (!this.engine || !this.workflowId) {
      throw new Error('No active workflow session');
    }

    // Get current step index by walking the workflow
    const workflow = this.registryProvider.getRegistry().get(this.workflowId);
    if (!workflow) throw new Error('Workflow not found');

    const stepOrder = this.getStepNodeIds(workflow);
    const currentNode = this.engine.currentNode();
    const currentIdx = currentNode
      ? stepOrder.indexOf(currentNode.id)
      : stepOrder.length;

    if (currentIdx <= 0) {
      // Already at first step — just reopen (reset status to in-progress)
      this.status = WorkflowStatus.IN_PROGRESS;
      return this.getState();
    }

    const targetIdx = currentIdx - 1;
    this.logger.log(
      `Decrementing: replaying to step ${targetIdx} (${stepOrder[targetIdx]})`,
    );

    // Save context (it has all accumulated values)
    const savedContext = { ...this.context };

    // Re-init engine
    this.agent = new GellishWorkflowAgent();
    this.engine = createEngine(
      this.registryProvider.getRegistry(),
      this.agent,
    );
    await this.engine.init(this.workflowId);
    await this.engine.step(); // suspend at first node

    // Replay inputs for steps 0..targetIdx-1 (advance through them)
    for (let i = 0; i < targetIdx; i++) {
      const nodeId = stepOrder[i];
      const stepInputs = this.inputHistory.get(nodeId);
      if (stepInputs) {
        for (const [key, entry] of stepInputs) {
          this.agent.setInput(key, entry);
        }
      }
      this.agent.requestAdvance();
      await this.engine.step(); // advance
      await this.engine.step(); // suspend at next
    }

    // Restore context
    this.context = savedContext;

    // Reset status back to in-progress (may have been 'pending' from validate)
    this.status = WorkflowStatus.IN_PROGRESS;

    return this.getState();
  }

  /**
   * GET /modelling/workflow/validate
   */
  validate(): ViewfinderWorkflowState {
    this.status = WorkflowStatus.PENDING;
    return this.getState();
  }

  /**
   * GET /modelling/workflow/finalize
   *
   * Persists generated facts to Archivist via batch submit.
   */
  async finalize(): Promise<{
    state: ViewfinderWorkflowState;
    facts: Fact[];
    persisted: boolean;
    error?: string;
  }> {
    if (this.status !== WorkflowStatus.PENDING) {
      throw new Error("Workflow must be in 'pending' status to finalize");
    }

    const state = this.getState();
    const facts = state.facts;

    if (!facts || facts.length === 0) {
      this.status = WorkflowStatus.COMPLETED;
      return { state, facts: [], persisted: true };
    }

    try {
      this.logger.log(`Persisting ${facts.length} facts to Archivist`);
      await this.archivistService.createFactBatch(facts);
      this.status = WorkflowStatus.COMPLETED;
      this.logger.log(`Successfully persisted ${facts.length} facts`);
      return { state: this.getState(), facts, persisted: true };
    } catch (error) {
      this.logger.error(`Failed to persist facts: ${error.message}`, error);
      // Stay in PENDING so user can retry
      return { state, facts, persisted: false, error: error.message };
    }
  }

  /**
   * GET /modelling/workflow/branch/:fieldId/:workflowId
   * Deferred for Phase 1.
   */
  branch(_fieldId: string, _workflowId: string): never {
    throw new Error('Workflow branching is not yet implemented (deferred)');
  }

  /**
   * GET /modelling/workflow/pop
   * Deferred for Phase 1.
   */
  pop(): never {
    throw new Error('Workflow pop is not yet implemented (deferred)');
  }

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  private trackInput(
    key: string,
    entry: { uid: number; value: string },
  ): void {
    if (!this.engine) return;
    const node = this.engine.currentNode();
    if (!node) return;

    const nodeId = node.id;
    if (!this.inputHistory.has(nodeId)) {
      this.inputHistory.set(nodeId, new Map());
    }
    this.inputHistory.get(nodeId)!.set(key, { ...entry });
  }

  private getStepNodeIds(workflow: any): string[] {
    const steps: string[] = [];
    let currentId = workflow.entry;
    const visited = new Set<string>();

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      const node = workflow.nodes[currentId];
      if (!node) break;

      const spec = node.spec as unknown as GellishStepSpec;
      if (spec.terminal) break;

      steps.push(currentId);

      const outgoing = workflow.edges.filter(
        (e: any) => e.from === currentId,
      );
      if (outgoing.length === 0) break;
      currentId = outgoing[0].to;
    }

    return steps;
  }
}
