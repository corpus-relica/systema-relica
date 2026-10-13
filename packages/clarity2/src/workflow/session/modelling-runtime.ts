import { randomUUID } from "crypto";
import { Statechart } from "@scion-scxml/core";
import type {
  CollectionRef,
  FieldValueData,
  ProcedureSummary,
  ReadContext,
  SessionActor,
  SessionStatus,
  SessionSummary,
  StepViewModel,
} from "@relica/types";
import type { SessionPrefill } from "@relica/websocket-contracts";
import type {
  ProcedureFrame,
  SessionRecord,
} from "../types/session-model.types";
import { ProcedureRegistry } from "./procedure-registry";
import { DraftModelSession } from "./draft-model-session";
import {
  SessionContext,
  SessionEventError,
  activeFrame,
  checkEvent,
  checkFieldValue,
  createSessionMachineFactory,
  currentStep,
  stepIndex,
  stepsOf,
} from "./session-machine";
import { buildPayload, subjectName } from "./payload-builder";
import { setFieldValue, fieldOf } from "./frame-state";
import type { SessionStore } from "./session-store";
import type { StepContextResolver } from "./step-context-resolver";
import type { SessionPreviewer } from "./session-previewer";
import type { SessionModel } from "./materialize";
import { framePurpose } from "./frame-purpose";
import { refusalOf } from "../../orchestration/submit-gate";

/** Who is asking and what they may read, as Portal described them. */
export interface SessionCaller {
  actor: SessionActor;
  readContext: ReadContext;
}

/**
 * The same answer for a session that doesn't exist, has expired, or belongs
 * to someone else (#1159): a guessed or leaked ID reveals nothing.
 */
export class SessionNotFoundError extends Error {
  constructor() {
    super("Session not found");
  }
}

/** A commit refused before anything was written; the session stays. */
export class SessionCommitError extends Error {}

/** Writes a batch of facts; the gateway's Archivist call (#1102). */
export type PersistFacts = (facts: any[]) => Promise<any[]>;

const HISTORY_LIMIT = 200;

/**
 * Modelling sessions (#1157): start, drive, read, list, commit and abort,
 * each for the session's owner only (#1159), with what they may read from
 * Portal (#990). Sessions are kept in a SessionStore as plain data (#1160);
 * the SCION statechart is rebuilt from its snapshot for each request, and
 * requests to one session run one at a time.
 */
export class ModellingRuntime {
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly registry: ProcedureRegistry,
    private readonly store: SessionStore,
    private readonly resolver: StepContextResolver,
    private readonly previewer: SessionPreviewer,
    private readonly now: () => Date = () => new Date(),
  ) {}

  listProcedures(): ProcedureSummary[] {
    return this.registry.list();
  }

  async init(
    procedureId: string,
    prefill: SessionPrefill | undefined,
    caller: SessionCaller,
  ): Promise<{ sessionId: string; viewModel: StepViewModel }> {
    requireReader(caller);
    const procedure = this.registry.require(procedureId);
    const sessionId = randomUUID();
    const at = this.now().toISOString();
    const drafts = DraftModelSession.empty();
    const draftModel = new DraftModelSession(drafts);
    const frameId = randomUUID();
    const subject = draftModel.create({
      name: "",
      category: procedure.category,
      procedureId,
      payloadType: procedure.payloadType,
      createdByFrameId: frameId,
    });
    const root: ProcedureFrame = {
      frameId,
      procedureId,
      currentStepId: procedure.steps[0].id,
      fieldValues: {},
      skippedStepIds: [],
      validationIssues: [],
      subject: { uid: subject.uid, name: "", isDraft: true },
    };
    applyPrefill(procedure.steps, root, prefill);
    const name = subjectName(procedure, root);
    root.subject.name = name;
    draftModel.rename(subject.uid, name);

    const record: SessionRecord = {
      sessionId,
      ownerUserId: caller.actor.userId,
      procedureId,
      frameStack: [root],
      drafts,
      machine: null,
      status: "in-progress",
      lastValidationIssues: [],
      history: [{ at, actor: caller.actor, event: "INIT" }],
      createdAt: at,
      updatedAt: at,
    };
    const sc = this.machine(record, draftModel);
    sc.start();
    record.machine = sc.getSnapshot();
    await this.refreshPreview(record, caller.readContext);
    await this.store.save(record);
    return { sessionId, viewModel: await this.viewModel(record, caller) };
  }

  apply(
    sessionId: string,
    event: { type: string; [key: string]: any },
    caller: SessionCaller,
  ): Promise<StepViewModel> {
    requireReader(caller);
    return this.locked(sessionId, async () => {
      const record = await this.load(sessionId, caller);
      const draftModel = new DraftModelSession(record.drafts);
      const ctx = this.context(record, draftModel);
      const sc = this.restore(record, ctx);
      checkEvent(ctx, event, stateOf(sc));
      const stepBefore = activeFrame(ctx).currentStepId;
      const depthBefore = record.frameStack.length;

      sc.gen({ name: event.type, data: event });

      record.machine = sc.getSnapshot();
      record.status = statusOf(sc);
      record.updatedAt = this.now().toISOString();
      record.history.push({
        at: record.updatedAt,
        actor: caller.actor,
        event: event.type,
        stepId: stepBefore,
        ...(event.fieldId ? { fieldId: event.fieldId } : {}),
        ...(event.fromProposalId
          ? { fromProposalId: event.fromProposalId }
          : {}),
      });
      record.history = record.history.slice(-HISTORY_LIMIT);

      const moved =
        record.frameStack.length !== depthBefore ||
        activeFrame(ctx).currentStepId !== stepBefore ||
        record.status !== "in-progress";
      if (moved) {
        await this.refreshPreview(record, caller.readContext);
      } else if (event.type === "SET_FIELD" && record.preview) {
        record.preview = { ...record.preview, stale: true };
      }
      await this.store.save(record);
      return this.viewModel(record, caller);
    });
  }

  async get(sessionId: string, caller: SessionCaller): Promise<StepViewModel> {
    requireReader(caller);
    return this.viewModel(await this.load(sessionId, caller), caller);
  }

  async list(caller: SessionCaller): Promise<SessionSummary[]> {
    const records = await this.store.listByOwner(caller.actor.userId);
    return records.map((record) => {
      const root = record.frameStack[0];
      const active = record.frameStack[record.frameStack.length - 1];
      const procedure = this.registry.get(record.procedureId);
      const step = this.registry
        .get(active.procedureId)
        ?.steps.find((s) => s.id === active.currentStepId);
      return {
        sessionId: record.sessionId,
        procedureId: record.procedureId,
        procedureLabel: procedure?.label ?? record.procedureId,
        subjectName: root?.subject.name || undefined,
        currentStepLabel: step?.label ?? active.currentStepId,
        status: record.status,
        updatedAt: record.updatedAt,
      };
    });
  }

  /**
   * Commit (#1163): refused unless the session is waiting to be committed and
   * the person was shown this exact state (`previewKey`), then written as
   * one batch by `persist`. A refusal or a rejected batch leaves the session
   * as it was, still waiting; a written session is gone.
   */
  commit(
    sessionId: string,
    input: { previewKey: string; collection: CollectionRef },
    caller: SessionCaller,
    persist: PersistFacts,
  ): Promise<any[]> {
    requireReader(caller);
    return this.locked(sessionId, async () => {
      const record = await this.load(sessionId, caller);
      if (record.commitUncertain) {
        throw new SessionCommitError(
          "An earlier commit of this session may have been written. Look the new kinds up; discard the session if they are there.",
        );
      }
      if (record.status !== "pending-commit") {
        throw new SessionCommitError(
          "Finish the procedure first: the session is not waiting to be committed",
        );
      }
      const draftModel = new DraftModelSession(record.drafts);
      const { preview, materialized } = await this.previewer.preview(
        this.models(record, draftModel),
        caller.readContext,
        input.collection,
      );
      if (preview.key !== input.previewKey) {
        throw new SessionCommitError(
          "The session changed since you reviewed it: review it again",
        );
      }
      // The same gate as a single form's submit (#1261).
      const refusal = refusalOf({
        errors: preview.errors,
        facts: materialized?.facts ?? [],
        factCheck: preview.factCheck,
      });
      if (refusal?.kind === "invalid") {
        throw new SessionCommitError(
          `The session can't be committed yet: ${refusal.reasons.join("; ")}`,
        );
      }
      if (refusal?.kind === "empty" || !materialized) {
        throw new SessionCommitError("The session has nothing to write");
      }
      if (refusal) {
        throw new SessionCommitError(
          `Archivist would refuse what the session writes:\n${refusal.reasons.join("\n")}`,
        );
      }

      let persisted: any[];
      try {
        persisted = await persist(materialized.facts);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        // A timeout may come after Archivist wrote the batch: a retry would
        // mint the same kinds again under new UIDs.
        if (/timed? ?out/i.test(reason)) {
          record.commitUncertain = reason;
          await this.store.save(record);
          throw new SessionCommitError(
            `The commit didn't answer in time and may have been written. Look the new kinds up before doing anything else. (${reason})`,
          );
        }
        throw error;
      }

      const ctx = this.context(record, draftModel);
      const sc = this.restore(record, ctx);
      sc.gen("COMMIT");
      await this.store.delete(sessionId);
      return persisted;
    });
  }

  abort(sessionId: string, caller: SessionCaller): Promise<void> {
    return this.locked(sessionId, async () => {
      await this.load(sessionId, caller);
      await this.store.delete(sessionId);
    });
  }

  // -------------------------------------------------------------------------

  private async load(
    sessionId: string,
    caller: SessionCaller,
  ): Promise<SessionRecord> {
    const record = await this.store.get(sessionId);
    if (!record || record.ownerUserId !== caller.actor.userId) {
      throw new SessionNotFoundError();
    }
    return record;
  }

  private context(
    record: SessionRecord,
    drafts: DraftModelSession,
  ): SessionContext {
    return { record, registry: this.registry, drafts, nextRejected: false };
  }

  private machine(
    record: SessionRecord,
    drafts: DraftModelSession,
  ): Statechart {
    return new Statechart(
      createSessionMachineFactory(this.context(record, drafts)),
    );
  }

  private restore(record: SessionRecord, ctx: SessionContext): Statechart {
    return new Statechart(createSessionMachineFactory(ctx), {
      snapshot: record.machine,
    } as any);
  }

  /**
   * The session's payloads, children first (#1163): the completed drafts in
   * the order they completed, then the frames on the stack from the
   * innermost out, the root last. A finished draft reopened on the stack
   * counts once, as its frame.
   */
  private models(
    record: SessionRecord,
    drafts: DraftModelSession,
  ): SessionModel[] {
    const onStack = new Set(record.frameStack.map((f) => f.subject.uid));
    const models: SessionModel[] = drafts.completed(onStack).map((draft) => ({
      draftUid: draft.uid,
      name: draft.name,
      category: draft.category,
      label: this.registry.get(draft.procedureId)?.label ?? draft.procedureId,
      payload: draft.payload!,
    }));
    for (const frame of [...record.frameStack].reverse()) {
      const procedure = this.registry.require(frame.procedureId);
      models.push({
        draftUid: frame.subject.uid,
        name: subjectName(procedure, frame),
        category: procedure.category,
        label: procedure.label,
        payload: buildPayload(procedure, frame),
      });
    }
    return models;
  }

  private async refreshPreview(
    record: SessionRecord,
    readContext: ReadContext,
  ): Promise<void> {
    const drafts = new DraftModelSession(record.drafts);
    record.preview = (
      await this.previewer.preview(this.models(record, drafts), readContext)
    ).preview;
  }

  private async viewModel(
    record: SessionRecord,
    caller: SessionCaller,
  ): Promise<StepViewModel> {
    const drafts = new DraftModelSession(record.drafts);
    const ctx = this.context(record, drafts);
    const frame = activeFrame(ctx);
    const step = currentStep(ctx);
    const steps = stepsOf(ctx, frame);
    const summaries = record.frameStack.map((f) => ({
      frameId: f.frameId,
      procedureId: f.procedureId,
      currentStepId: f.currentStepId,
      label: this.registry.get(f.procedureId)?.label ?? f.procedureId,
      ...(f.subject.name ? { subjectName: f.subject.name } : {}),
      subjectUid: f.subject.uid,
      ...(f.returnTo?.editing ? { editing: true } : {}),
      ...optional("purpose", framePurpose(this.registry, record.frameStack, f)),
    }));
    const index = stepIndex(ctx, frame);
    return {
      sessionId: record.sessionId,
      stack: summaries,
      activeFrame: summaries[summaries.length - 1],
      currentStep: step,
      stepNumber: index + 1,
      stepCount: steps.length,
      resolvedFields: await this.resolver.resolveFields({
        frame,
        step,
        steps,
        drafts,
        readContext: caller.readContext,
        stack: record.frameStack,
        purpose: summaries[summaries.length - 1].purpose,
      }),
      isTerminalStep: step.terminal === true || index === steps.length - 1,
      isFirstStepOfRoot: record.frameStack.length === 1 && index === 0,
      drafts: drafts.summaries(),
      validationIssues: record.lastValidationIssues,
      status: record.status,
      ...(record.preview ? { preview: record.preview } : {}),
      updatedAt: record.updatedAt,
    };
  }

  /** One request at a time per session. */
  private async locked<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(sessionId) ?? Promise.resolve();
    const run = previous.catch(() => undefined).then(fn);
    this.locks.set(sessionId, run);
    try {
      return await run;
    } finally {
      if (this.locks.get(sessionId) === run) this.locks.delete(sessionId);
    }
  }
}

function requireReader(caller: SessionCaller): void {
  if (!caller?.actor?.userId) {
    throw new SessionEventError("A session needs a signed-in caller");
  }
  if (!caller.readContext?.visibleCollections?.length) {
    throw new SessionEventError(
      "A session needs the caller's visible collections",
    );
  }
}

/** `{ [key]: value }` when there is a value, else nothing to spread. */
const optional = <K extends string, V>(key: K, value: V | undefined) =>
  (value === undefined ? {} : { [key]: value }) as Partial<Record<K, V>>;

const stateOf = (sc: Statechart): string =>
  ((sc.getConfiguration() as string[]) ?? [])[0] ?? "running";

function statusOf(sc: Statechart): SessionStatus {
  switch (stateOf(sc)) {
    case "pending_commit":
      return "pending-commit";
    case "committed":
      return "committed";
    case "aborted":
      return "aborted";
    default:
      return "in-progress";
  }
}

/** Values to start from, by step and field (#1161). */
function applyPrefill(
  steps: { id: string; fields: any[] }[],
  frame: ProcedureFrame,
  prefill: SessionPrefill | undefined,
): void {
  for (const [stepId, values] of Object.entries(prefill ?? {})) {
    const step = steps.find((s) => s.id === stepId);
    if (!step) throw new SessionEventError(`No step "${stepId}" to pre-fill`);
    for (const [fieldId, value] of Object.entries(values)) {
      const field = fieldOf(step as any, fieldId);
      if (!field) {
        throw new SessionEventError(
          `Step "${stepId}" has no field "${fieldId}"`,
        );
      }
      // Nothing is defined yet at the start: no drafts to refer to.
      checkFieldValue(
        field,
        value as FieldValueData,
        () => "A pre-fill can't refer to a draft",
      );
      setFieldValue(frame, fieldId, value as FieldValueData, stepId);
    }
  }
}
