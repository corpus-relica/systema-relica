import { SCRIPT_REF, type MethodScriptStep } from "@relica/websocket-contracts";
import { isUid, Uid } from "@relica/types";
import { MethodResult } from "../method-runtime.types";

/**
 * References between the steps of a method script (#1264).
 *
 * A step named with `let` can be used by later steps: `$name` stands for its
 * first return value, `$name.key` for a named one. Only a whole string is a
 * reference, so "$5 fee" stays text; `$$` at the start is a literal `$`.
 */

export type StepValues = Record<string, Uid | Uid[]>;

export interface StepBinding {
  /** The step's first return value, or the entity it made. */
  primary?: Uid;
  values: StepValues;
}

/** A reference that can't be filled in; the runner reports it as the step's failure. */
export class ScriptRefError extends Error {}

const stepLabel = (step: MethodScriptStep, index: number) =>
  `Step ${index + 1} (${step.let ? `${step.let}: ` : ""}${step.method})`;

/** Every reference in a value, however deeply nested. */
function refsIn(value: unknown, found: string[] = []): string[] {
  if (typeof value === "string") {
    if (SCRIPT_REF.test(value)) found.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) refsIn(item, found);
  } else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) refsIn(item, found);
  }
  return found;
}

/**
 * Refuses a script whose references can't work, before anything runs: two
 * steps with the same name, or a reference to a step that isn't named
 * before it.
 */
export function checkScriptRefs(steps: MethodScriptStep[]): void {
  const named = new Set<string>();
  steps.forEach((step, index) => {
    for (const ref of refsIn([step.target, step.args ?? {}])) {
      const name = SCRIPT_REF.exec(ref)![1];
      if (!named.has(name)) {
        throw new Error(
          `${stepLabel(step, index)} refers to ${ref}, but no earlier step is named "${name}"`,
        );
      }
    }
    if (step.let) {
      if (named.has(step.let)) {
        throw new Error(
          `${stepLabel(step, index)}: another step is already named "${step.let}"`,
        );
      }
      named.add(step.let);
    }
  });
}

/**
 * What later steps can use from a step's raw result (UIDs, never the
 * hydrated return values): its return values, and as `primary` the first of
 * them (the first item of an array), else the entity it made.
 */
export function bindingOf(raw: MethodResult): StepBinding {
  const values: StepValues = { ...(raw.returnMap ?? {}) };
  const first = Object.values(values)[0];
  const primary =
    first === undefined
      ? isUid(raw.entityUid)
        ? raw.entityUid
        : undefined
      : Array.isArray(first)
        ? first[0]
        : first;
  return { primary, values };
}

function resolveRef(
  ref: string,
  bindings: Map<string, StepBinding>,
): Uid | Uid[] {
  const [, name, key] = SCRIPT_REF.exec(ref)!;
  const binding = bindings.get(name);
  if (!binding) {
    throw new ScriptRefError(`${ref}: no earlier step is named "${name}"`);
  }
  if (key === undefined) {
    if (binding.primary === undefined) {
      throw new ScriptRefError(`${ref}: step "${name}" returned nothing`);
    }
    return binding.primary;
  }
  if (!(key in binding.values)) {
    const keys = Object.keys(binding.values);
    throw new ScriptRefError(
      `${ref}: step "${name}" returned no "${key}"` +
        (keys.length ? ` (it returned ${keys.join(", ")})` : ""),
    );
  }
  return binding.values[key];
}

/**
 * Fills in every reference in a value. Throws ScriptRefError when one
 * can't be filled in.
 */
export function fillRefs(
  value: unknown,
  bindings: Map<string, StepBinding>,
): unknown {
  if (typeof value === "string") {
    if (SCRIPT_REF.test(value)) return resolveRef(value, bindings);
    return value.startsWith("$$") ? value.slice(1) : value;
  }
  if (Array.isArray(value))
    return value.map((item) => fillRefs(item, bindings));
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, fillRefs(v, bindings)]),
    );
  }
  return value;
}

/** A step's target, filled in; it must come out as one UID. */
export function fillTarget(
  target: MethodScriptStep["target"],
  bindings: Map<string, StepBinding>,
): Uid {
  // A reference starts with `$`, which no UID does
  if (!SCRIPT_REF.test(target)) return target;
  const filled = resolveRef(target, bindings);
  if (Array.isArray(filled)) {
    throw new ScriptRefError(
      `${target} is a list of ${filled.length}; a target must be one entity`,
    );
  }
  return filled;
}
