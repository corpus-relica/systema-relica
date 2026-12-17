import type { ProcedureSummary, StepSpec } from "@relica/types";
import type { ProcedureDefinition } from "../types/session-model.types";

/** The procedures a session can run, by id. */
export class ProcedureRegistry {
  private readonly procedures = new Map<string, ProcedureDefinition>();

  register(procedure: ProcedureDefinition): this {
    this.procedures.set(procedure.id, procedure);
    return this;
  }

  get(procedureId: string): ProcedureDefinition | undefined {
    return this.procedures.get(procedureId);
  }

  /** The procedure, or an error naming it. */
  require(procedureId: string): ProcedureDefinition {
    const procedure = this.procedures.get(procedureId);
    if (!procedure) throw new Error(`Unknown procedure: ${procedureId}`);
    return procedure;
  }

  getSteps(procedureId: string): StepSpec[] | undefined {
    return this.procedures.get(procedureId)?.steps;
  }

  list(): ProcedureSummary[] {
    return [...this.procedures.values()].map(
      ({ id, label, description, category, payloadType, rootable }) => ({
        id,
        label,
        description,
        category,
        payloadType,
        rootable,
      }),
    );
  }
}
