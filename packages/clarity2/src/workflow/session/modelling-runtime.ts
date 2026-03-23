import { randomUUID } from 'crypto';
import type { Fact, ValidationIssue } from '@relica/types';
import type { SessionEvent } from '@relica/websocket-contracts';
import type { StepSpec, StepViewModel } from '@relica/types';
import { Statechart } from '@scion-scxml/core';
import type {
  ModellingRuntime as IModellingRuntime,
  StepContextResolver,
  SemanticQueryService,
  ProcedureFrame,
} from '../types/session-model.types';
import type { EntityRef } from '@relica/types';
import { DraftModelSession } from './draft-model-session';
import { ProcedureRegistry } from './procedure-registry';
import {
  createSessionMachineFactory,
  SessionContext,
} from './session-machine';
import { setFieldValue } from './frame-state';

// ---------------------------------------------------------------------------
// Active session record
// ---------------------------------------------------------------------------

interface ActiveSession {
  sc: Statechart; // SCION Statechart instance
  ctx: SessionContext;
}

// ---------------------------------------------------------------------------
// ModellingRuntime
// ---------------------------------------------------------------------------

/**
 * SCION-based modelling runtime.
 *
 * Owns the session map, creates SCION interpreters per session, dispatches
 * events, and delegates view-model production to StepContextResolver.
 *
 * Plain class (not @Injectable) — instantiated by a factory provider in
 * WorkflowModule.
 */
export class ModellingRuntime implements IModellingRuntime {
  private readonly sessions = new Map<string, ActiveSession>();

  constructor(
    private readonly procedureRegistry: ProcedureRegistry,
    private readonly stepContextResolver: StepContextResolver,
    private readonly queryService: SemanticQueryService,
  ) {}

  // -------------------------------------------------------------------------
  // init
  // -------------------------------------------------------------------------

  async init(
    procedureId: string,
    initialContext?: Record<string, EntityRef | string>,
  ): Promise<{ sessionId: string; viewModel: StepViewModel }> {
    const steps = this.procedureRegistry.getSteps(procedureId);
    if (!steps || steps.length === 0) {
      throw new Error(`Unknown procedure: ${procedureId}`);
    }

    const draftModel = new DraftModelSession();
    const rootFrame: ProcedureFrame = {
      frameId: randomUUID(),
      procedureId,
      currentStepId: steps[0].id,
      fieldValues: {},
      validationIssues: [],
    };

    // Extract subject from initial context if provided
    if (initialContext?.['subject']) {
      rootFrame.subject = initialContext['subject'] as EntityRef;
    }

    // Pre-populate field values from initial context
    if (initialContext) {
      for (const [fieldId, value] of Object.entries(initialContext)) {
        if (fieldId === 'subject') continue; // handled above as frame.subject
        setFieldValue(rootFrame, fieldId, { value }, steps[0].id);
      }
    }

    const ctx: SessionContext = {
      frameStack: [rootFrame],
      draftModel,
      procedureRegistry: this.procedureRegistry,
      lastValidationIssues: [],
      nextRejected: false,
    };

    const modelFactory = createSessionMachineFactory(ctx);
    const sc = new Statechart(modelFactory);
    sc.start();

    const sessionId = draftModel.sessionId;
    this.sessions.set(sessionId, { sc, ctx });

    const viewModel = await this.buildViewModel(sessionId);
    return { sessionId, viewModel };
  }

  // -------------------------------------------------------------------------
  // apply
  // -------------------------------------------------------------------------

  async apply(
    sessionId: string,
    event: SessionEvent,
  ): Promise<StepViewModel> {
    const session = this.getSession(sessionId);
    const { sc, ctx } = session;

    // Reset rejection flag before dispatch
    ctx.nextRejected = false;

    sc.gen({ name: event.type, data: event });

    return this.buildViewModel(sessionId);
  }

  // -------------------------------------------------------------------------
  // getDraftFacts
  // -------------------------------------------------------------------------

  async getDraftFacts(sessionId: string): Promise<Fact[]> {
    const session = this.getSession(sessionId);
    return session.ctx.draftModel.draftFacts as unknown as Fact[];
  }

  // -------------------------------------------------------------------------
  // validateSession
  // -------------------------------------------------------------------------

  validateSession(sessionId: string): ValidationIssue[] {
    const session = this.getSession(sessionId);
    return session.ctx.draftModel.validate();
  }

  // -------------------------------------------------------------------------
  // commit
  // -------------------------------------------------------------------------

  async commit(
    sessionId: string,
    _collectionUid: number,
    _collectionName: string,
  ): Promise<Fact[]> {
    const session = this.getSession(sessionId);
    const { sc, ctx } = session;

    // Transition to committed state
    sc.gen('COMMIT');

    // The draft facts are the source of truth for what to persist
    const draftFacts = ctx.draftModel.draftFacts;

    // Clean up session
    this.sessions.delete(sessionId);

    // Return draft facts cast as Fact[] — the actual persistence
    // (calling ArchivistService.createFactBatch) is handled by the
    // gateway adapter in #555, not by the runtime directly
    return draftFacts as unknown as Fact[];
  }

  // -------------------------------------------------------------------------
  // abort
  // -------------------------------------------------------------------------

  abort(sessionId: string): void {
    const session = this.getSession(sessionId);
    session.sc.gen('ABORT');
    this.sessions.delete(sessionId);
  }

  // -------------------------------------------------------------------------
  // Internal helpers
  // -------------------------------------------------------------------------

  private getSession(sessionId: string): ActiveSession {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }
    return session;
  }

  private async buildViewModel(sessionId: string): Promise<StepViewModel> {
    const session = this.getSession(sessionId);
    const { sc, ctx } = session;
    const step = this.getCurrentStep(ctx);

    const viewModel = await this.stepContextResolver.resolve(
      ctx.frameStack,
      step,
      ctx.draftModel,
      this.queryService,
    );

    // Determine isFirstStepOfRoot (resolver can't — it lacks procedure registry)
    const frame = ctx.frameStack[ctx.frameStack.length - 1];
    const allSteps = this.procedureRegistry.getSteps(frame.procedureId)!;
    const stepIdx = allSteps.findIndex((s) => s.id === frame.currentStepId);
    viewModel.isFirstStepOfRoot = ctx.frameStack.length === 1 && stepIdx === 0;

    // Override status based on SCION state
    const config = sc.getConfiguration() as string[];
    if (config.includes('pending_commit')) {
      viewModel.status = 'pending-commit';
    } else if (config.includes('committed')) {
      viewModel.status = 'committed';
    } else if (sc.isFinal()) {
      viewModel.status = 'error'; // aborted or unknown final
    }

    // Attach validation issues from the context
    if (ctx.lastValidationIssues.length > 0) {
      viewModel.validationIssues = ctx.lastValidationIssues;
    }

    return viewModel;
  }

  private getCurrentStep(ctx: SessionContext): StepSpec {
    const frame = ctx.frameStack[ctx.frameStack.length - 1];
    const steps = this.procedureRegistry.getSteps(frame.procedureId)!;
    const step = steps.find((s) => s.id === frame.currentStepId);
    if (!step) {
      throw new Error(
        `Step not found: ${frame.currentStepId} in procedure ${frame.procedureId}`,
      );
    }
    return step;
  }
}
