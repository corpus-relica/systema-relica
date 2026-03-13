import type {
  StepSpec,
  StepViewModel,
  FrameSummary,
} from '@relica/types';
import type {
  ProcedureFrame,
  DraftModelSession,
  StepContextResolver,
  SemanticQueryService,
} from '../types/session-model.types';

/**
 * Stub StepContextResolver that returns `resolvedFields: []`.
 *
 * Sufficient for control-flow testing in #552. The real implementation
 * with candidate resolution and field value reconstruction is #554.
 */
export class NullStepContextResolver implements StepContextResolver {
  async resolve(
    frameStack: ProcedureFrame[],
    step: StepSpec,
    session: DraftModelSession,
    _queryService: SemanticQueryService,
  ): Promise<StepViewModel> {
    const summaries: FrameSummary[] = frameStack.map((f) => ({
      frameId: f.frameId,
      procedureId: f.procedureId,
      currentStepId: f.currentStepId,
      label: f.procedureId,
    }));
    const activeFrame = summaries[summaries.length - 1];

    return {
      sessionId: session.sessionId,
      stack: summaries,
      activeFrame,
      currentStep: step,
      resolvedFields: [],
      isTerminalStep: step.terminal ?? false,
      isFirstStepOfRoot: false,
      draftFacts: session.draftFacts,
      draftEntities: session.draftEntities,
      validationIssues:
        frameStack[frameStack.length - 1].validationIssues,
      status: 'in-progress',
    };
  }
}
