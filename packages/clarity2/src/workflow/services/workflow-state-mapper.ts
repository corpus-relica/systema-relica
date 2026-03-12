import { Injectable } from '@nestjs/common';
import { ReflexEngine, Workflow } from '@corpus-relica/reflex';
import { Fact } from '@relica/types';
import {
  ViewfinderWorkflowState,
  WorkflowStackFrame,
  GellishStepSpec,
  WorkflowStatus,
} from '../types/workflow.types';
import { GellishWorkflowAgent } from '../agent/gellish-workflow-agent';
import { generateAllFacts, dedupFacts } from '../facts/fact-generator';
import { stepSpecsById } from '../definitions/step-specs';

/**
 * Maps Reflex engine state → Viewfinder-facing state shape.
 */
@Injectable()
export class WorkflowStateMapper {
  mapToViewfinderState(
    engine: ReflexEngine | null,
    agent: GellishWorkflowAgent | null,
    workflowId: string | null,
    status: WorkflowStatus,
    context: Record<string, { uid: number; value: string }>,
    workflowStack: WorkflowStackFrame[] = [],
    accumulatedFacts: Fact[] = [],
  ): ViewfinderWorkflowState {
    if (!engine || !workflowId) {
      return this.emptyState();
    }

    const node = engine.currentNode();
    const workflow = engine.currentWorkflow();
    const spec = node?.spec as unknown as GellishStepSpec | null;

    // Build current step info
    const currentStep = spec && !spec.terminal
      ? {
          id: spec.id,
          description: spec.description,
          fieldSources: spec.fieldSources,
        }
      : null;

    // Map engine status to workflow status string
    const mappedStatus = this.mapStatus(status, engine);

    // Check if current node is the final step (edge leads to DONE terminal)
    const isFinalStep = this.checkIsFinalStep(engine, workflow);

    // Build facts: current workflow facts + accumulated sub-workflow facts
    const currentFacts = this.buildFacts(workflow, context);
    const facts = accumulatedFacts.length > 0
      ? dedupFacts([...accumulatedFacts, ...currentFacts])
      : currentFacts;

    // Build tree (placeholder for future visualization)
    const tree: Array<[string, string | null]> = [];

    // Stack: parent workflow IDs + current workflow ID
    const stack = [
      ...workflowStack.map((f) => f.workflowId),
      workflowId,
    ];

    return {
      workflow: {
        id: workflowId,
        currentStep,
        status: mappedStatus,
        isFinalStep,
      },
      stack,
      context,
      isComplete: status === WorkflowStatus.COMPLETED,
      tree,
      facts,
    };
  }

  private emptyState(): ViewfinderWorkflowState {
    return {
      workflow: {
        id: '',
        currentStep: null,
        status: WorkflowStatus.NOT_STARTED,
        isFinalStep: false,
      },
      stack: [],
      context: {},
      isComplete: false,
      tree: [],
      facts: [],
    };
  }

  private mapStatus(status: WorkflowStatus, engine: ReflexEngine): string {
    if (status !== WorkflowStatus.NOT_STARTED) {
      return status;
    }
    const engineStatus = engine.status();
    switch (engineStatus) {
      case 'suspended':
        return WorkflowStatus.IN_PROGRESS;
      case 'completed':
        return WorkflowStatus.COMPLETED;
      default:
        return WorkflowStatus.IN_PROGRESS;
    }
  }

  private checkIsFinalStep(
    engine: ReflexEngine,
    workflow: Workflow | null,
  ): boolean {
    if (!workflow) return false;
    const node = engine.currentNode();
    if (!node) return false;

    // Find outgoing edges from current node
    const outgoing = workflow.edges.filter((e) => e.from === node.id);
    if (outgoing.length === 0) return false;

    // Final step = only outgoing edge leads to DONE terminal
    if (outgoing.length === 1) {
      const targetNode = workflow.nodes[outgoing[0].to];
      const targetSpec = targetNode?.spec as unknown as GellishStepSpec;
      return targetSpec?.terminal === true;
    }

    return false;
  }

  private buildFacts(
    workflow: Workflow | null,
    context: Record<string, { uid: number; value: string }>,
  ): Fact[] {
    if (!workflow) return [];

    const lookup = (name: string) => context[name] || null;

    // Get the step order from workflow definition
    const workflowDef = this.getStepOrder(workflow);
    if (!workflowDef) return [];

    return generateAllFacts(workflowDef, lookup);
  }

  private getStepOrder(
    workflow: Workflow,
  ): Array<{
    stepId: string;
    required: boolean;
    createPatterns: string[];
  }> | null {
    // Walk the workflow graph from entry to terminal
    const steps: Array<{
      stepId: string;
      required: boolean;
      createPatterns: string[];
    }> = [];

    let currentId = workflow.entry;
    const visited = new Set<string>();

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      const node = workflow.nodes[currentId];
      if (!node) break;

      const spec = node.spec as unknown as GellishStepSpec;
      if (spec.terminal) break;

      const stepSpec = stepSpecsById[spec.id];
      if (stepSpec) {
        steps.push({
          stepId: spec.id,
          required: steps.length === 0, // First step is required, rest optional
          createPatterns: stepSpec.create,
        });
      }

      // Follow the single outgoing edge (linear workflow)
      const outgoing = workflow.edges.filter((e) => e.from === currentId);
      if (outgoing.length === 0) break;
      currentId = outgoing[0].to;
    }

    return steps;
  }
}
