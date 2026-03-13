import type { StepSpec } from '@relica/types';

/**
 * Maps procedureId to an ordered array of StepSpec.
 *
 * Plain class — same lifecycle pattern as DraftModelSession.
 * Real Gellish procedure registration deferred to #553.
 */
export class ProcedureRegistry {
  private readonly procedures = new Map<string, StepSpec[]>();

  register(procedureId: string, steps: StepSpec[]): this {
    this.procedures.set(procedureId, steps);
    return this;
  }

  getSteps(procedureId: string): StepSpec[] | undefined {
    return this.procedures.get(procedureId);
  }

  list(): string[] {
    return Array.from(this.procedures.keys());
  }
}
