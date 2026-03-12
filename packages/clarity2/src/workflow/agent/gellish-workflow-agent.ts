import {
  DecisionAgent,
  DecisionContext,
  Decision,
  BlackboardWrite,
} from '@corpus-relica/reflex';
import { GellishStepSpec } from '../types/workflow.types';

/**
 * GellishWorkflowAgent — Decision agent for Gellish modeling workflows.
 *
 * At each human-facing node, returns `suspend` to await user input.
 * When `requestAdvance()` is called, collects pending inputs as blackboard
 * writes, picks the single valid edge, and returns `advance`.
 * At terminal nodes (spec.terminal === true), returns `complete`.
 */
export class GellishWorkflowAgent implements DecisionAgent {
  private _pendingInputs: Map<string, { uid: number; value: string }> =
    new Map();
  private _advanceRequested = false;

  /**
   * Buffer a field input. Called by WorkflowSessionService when
   * setValue/setKGValue is invoked.
   */
  setInput(fieldName: string, entry: { uid: number; value: string }): void {
    this._pendingInputs.set(fieldName, entry);
  }

  /**
   * Signal that the user wants to advance to the next step.
   * Called by WorkflowSessionService on incrementStep.
   */
  requestAdvance(): void {
    this._advanceRequested = true;
  }

  /**
   * Check if advance has been requested (useful for testing).
   */
  get advanceRequested(): boolean {
    return this._advanceRequested;
  }

  /**
   * Get a copy of pending inputs (useful for testing/state inspection).
   */
  get pendingInputs(): Map<string, { uid: number; value: string }> {
    return new Map(this._pendingInputs);
  }

  async resolve(context: DecisionContext): Promise<Decision> {
    const spec = context.node.spec as unknown as GellishStepSpec;

    // Terminal node → complete
    if (spec.terminal) {
      return { type: 'complete' };
    }

    // Not yet asked to advance → suspend (awaiting input)
    if (!this._advanceRequested) {
      return { type: 'suspend', reason: 'Awaiting user input' };
    }

    // Advance requested → collect writes, pick edge, advance
    const writes: BlackboardWrite[] = [];
    for (const [key, entry] of this._pendingInputs) {
      writes.push({ key, value: entry });
    }

    // Clear buffer and reset flag
    this._pendingInputs.clear();
    this._advanceRequested = false;

    // Pick the single valid edge (linear workflow for Phase 1)
    if (context.validEdges.length === 0) {
      return { type: 'suspend', reason: 'No valid edges available' };
    }

    const edge = context.validEdges[0];
    return { type: 'advance', edge: edge.id, writes };
  }
}
