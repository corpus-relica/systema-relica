import type {
  StepSpec,
  StepViewModel,
  FrameSummary,
  ResolvedField,
  OptionRef,
  FieldSpec,
  FieldSourceSpec,
} from '@relica/types';
import type {
  ProcedureFrame,
  DraftModelSession,
  StepContextResolver as IStepContextResolver,
  SemanticQueryService,
} from '../types/session-model.types';

/**
 * Resolves the current procedure state into a render-ready StepViewModel.
 *
 * For each field in the current step:
 *   1. Reads the current value from the active frame's fieldValues
 *   2. Resolves candidates based on FieldSourceSpec kinds
 *   3. Collects validation issues from the active frame
 *   4. Produces a ResolvedField
 *
 * The StepContextResolver uses `queryService.queryCandidates()` for
 * `knowledge-graph` sources, and dispatches to purpose-specific methods
 * for `semantic` sources (e.g. qualifyingAspectsForSupertypeAxes).
 *
 * Plain class — not @Injectable.
 */
export class StepContextResolverImpl implements IStepContextResolver {
  async resolve(
    frameStack: ProcedureFrame[],
    step: StepSpec,
    session: DraftModelSession,
    queryService: SemanticQueryService,
  ): Promise<StepViewModel> {
    const activeFrame = frameStack[frameStack.length - 1];

    // Resolve each field in the current step
    const resolvedFields = await Promise.all(
      step.fields.map((field) =>
        this.resolveField(field, activeFrame, session, queryService),
      ),
    );

    // Build frame summaries for the stack
    const stack: FrameSummary[] = frameStack.map((f) => ({
      frameId: f.frameId,
      procedureId: f.procedureId,
      currentStepId: f.currentStepId,
      label: f.procedureId,
    }));

    const activeFrameSummary = stack[stack.length - 1];

    return {
      sessionId: session.sessionId,
      stack,
      activeFrame: activeFrameSummary,
      currentStep: step,
      resolvedFields,
      isTerminalStep: step.terminal ?? false,
      draftFacts: session.draftFacts,
      draftEntities: session.draftEntities,
      validationIssues: activeFrame.validationIssues,
      status: 'in-progress',
    };
  }

  // -------------------------------------------------------------------------
  // Field resolution
  // -------------------------------------------------------------------------

  private async resolveField(
    field: FieldSpec,
    frame: ProcedureFrame,
    session: DraftModelSession,
    queryService: SemanticQueryService,
  ): Promise<ResolvedField> {
    const fieldValue = frame.fieldValues[field.id];
    const currentValue = fieldValue?.value ?? null;

    // Collect candidates from all applicable sources
    const candidates: OptionRef[] = [];

    for (const source of field.sources) {
      const sourceCandidates = await this.resolveCandidatesFromSource(
        source,
        frame,
        session,
        queryService,
      );
      candidates.push(...sourceCandidates);
    }

    // Pull field-level validation issues from the frame
    const validationIssues = frame.validationIssues.filter(
      (issue) => issue.fieldId === field.id,
    );

    return {
      spec: field,
      currentValue,
      candidates,
      validationIssues,
      isLoading: false,
    };
  }

  private async resolveCandidatesFromSource(
    source: FieldSourceSpec,
    frame: ProcedureFrame,
    session: DraftModelSession,
    queryService: SemanticQueryService,
  ): Promise<OptionRef[]> {
    switch (source.kind) {
      case 'context':
        // Context values are set via initialContext or RETURN — no candidates
        return [];

      case 'knowledge-graph':
        // Delegate to the generic queryCandidates which merges KG + draft
        return queryService.queryCandidates(
          source.gelQuery,
          source.matchVar,
          session,
        );

      case 'semantic':
        return this.resolveSemanticSource(source.method, frame, session, queryService);

      case 'draft':
        // All draft entities as candidates
        return session.draftEntities.map((entity) => ({
          uid: entity.uid,
          name: entity.name,
          isDraft: true,
          source: 'draft' as const,
        }));

      case 'child-procedure':
        // No candidates — this source enables "Define New" in the UI
        return [];

      default:
        return [];
    }
  }

  private async resolveSemanticSource(
    method: string,
    frame: ProcedureFrame,
    session: DraftModelSession,
    queryService: SemanticQueryService,
  ): Promise<OptionRef[]> {
    const scope = { frame, draft: session };

    switch (method) {
      case 'qualifyingAspectsForSupertypeAxes':
        if (!frame.subject) return [];
        return queryService.qualifyingAspectsForSupertypeAxes(frame.subject, scope);

      case 'candidateConceptualAspectsForNewQualification':
        return queryService.candidateConceptualAspectsForNewQualification(frame, scope);

      default:
        return [];
    }
  }
}
