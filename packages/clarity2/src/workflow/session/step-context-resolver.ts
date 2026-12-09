import type {
  EntityRef,
  FieldSpec,
  OptionRef,
  ReadContext,
  ResolvedField,
  StepSpec,
} from "@relica/types";
import type { ProcedureFrame } from "../types/session-model.types";
import type { DraftModelSession } from "./draft-model-session";
import type { SemanticQueryService } from "./semantic-query.service";
import { emptyValue, getFieldValue, isEntityRef } from "./frame-state";
import { type Uid, isUid } from "@relica/types";

/**
 * The current step's fields, ready to render or reason about (#1169): each
 * field's value, the suggestions its named queries offer, and the drafts of
 * the session it may take. A search source adds nothing here: the driver
 * searches with the field's constraint, so the view model never carries a
 * whole category.
 */
export class StepContextResolver {
  constructor(private readonly queries: SemanticQueryService) {}

  async resolveFields(input: {
    frame: ProcedureFrame;
    step: StepSpec;
    steps: StepSpec[];
    drafts: DraftModelSession;
    readContext: ReadContext;
    /** The whole stack: drafts further up it may be offered too. */
    stack?: ProcedureFrame[];
    /** Why the active frame is being defined (framePurpose). */
    purpose?: string;
  }): Promise<ResolvedField[]> {
    const { frame, step } = input;
    const supertypes = supertypesOf(frame, input.steps);
    return Promise.all(
      step.fields.map(async (field) => {
        const candidates = await this.candidatesFor(field, {
          ...input,
          supertypes,
        });
        const columnCandidates = field.columns
          ? Object.fromEntries(
              await Promise.all(
                field.columns.map(async (column) => [
                  column.id,
                  await this.candidatesFor(column, { ...input, supertypes }),
                ]),
              ),
            )
          : undefined;
        return {
          spec: field,
          currentValue: getFieldValue(frame, field.id) ?? emptyValue(field),
          candidates,
          ...(columnCandidates ? { columnCandidates } : {}),
          validationIssues: frame.validationIssues.filter(
            (issue) => issue.fieldId === field.id,
          ),
          isLoading: false,
        };
      }),
    );
  }

  private async candidatesFor(
    field: FieldSpec,
    input: {
      frame: ProcedureFrame;
      drafts: DraftModelSession;
      readContext: ReadContext;
      supertypes: EntityRef[];
      stack?: ProcedureFrame[];
      purpose?: string;
    },
  ): Promise<OptionRef[]> {
    const options: OptionRef[] = [];
    for (const source of field.sources) {
      if (source.kind === "suggestions") {
        options.push(
          ...(await this.queries.suggest(
            source.query,
            { supertypes: input.supertypes },
            input.readContext,
          )),
        );
      } else if (source.kind === "draft") {
        options.push(
          ...input.drafts.records
            .filter(
              (draft) =>
                draft.complete &&
                draft.uid !== input.frame.subject.uid &&
                source.categories.includes(draft.category),
            )
            .map((draft) => ({
              uid: draft.uid,
              name: draft.name,
              isDraft: true,
              source: "draft" as const,
              rationale: "defined earlier in this session",
            })),
          ...this.ancestorsFor(source.categories, input),
        );
      }
    }
    const seen = new Set<Uid>();
    return options.filter((option) =>
      seen.has(option.uid) ? false : (seen.add(option.uid), true),
    );
  }

  /**
   * Drafts still being defined further up the stack (#1157): the frame you came
   * from, and its own parents. They can be picked, but the one you came from
   * already says something about this frame's entity, so the rationale says
   * what, and to pick it only for something else.
   */
  private ancestorsFor(
    categories: string[],
    input: {
      frame: ProcedureFrame;
      drafts: DraftModelSession;
      stack?: ProcedureFrame[];
      purpose?: string;
    },
  ): OptionRef[] {
    const stack = input.stack ?? [];
    const parentFrameId = input.frame.returnTo?.parentFrameId;
    const newName = input.frame.subject.name || "the new one";
    return stack
      .filter((f) => f.frameId !== input.frame.frameId && f.subject.name)
      .flatMap((f) => {
        const draft = input.drafts.get(f.subject.uid);
        if (!draft || !categories.includes(draft.category)) return [];
        const direct = f.frameId === parentFrameId && input.purpose;
        return [
          {
            uid: draft.uid,
            name: f.subject.name,
            isDraft: true,
            source: "draft" as const,
            inProgress: true,
            rationale: direct
              ? `${f.subject.name} is still being defined, and already relates to ${newName}: "${input.purpose}". Pick it here only to state something that doesn't.`
              : `${f.subject.name} is still being defined in this session.`,
          },
        ];
      });
  }
}

/**
 * The frame's picked supertypes: the values of its fields that land at
 * `supertypes…` in the payload.
 */
function supertypesOf(frame: ProcedureFrame, steps: StepSpec[]): EntityRef[] {
  const out: EntityRef[] = [];
  for (const step of steps) {
    for (const field of step.fields) {
      if (!field.payloadPath?.startsWith("supertypes")) continue;
      const value = getFieldValue(frame, field.id, step.id);
      const refs = Array.isArray(value) ? value : [value];
      for (const ref of refs) {
        if (isEntityRef(ref) && !ref.isDraft && isUid(ref.uid)) out.push(ref);
      }
    }
  }
  return out;
}
