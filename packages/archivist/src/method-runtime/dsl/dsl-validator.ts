import type {
  ParsedMethodDSL,
  DSLExecutableStep,
  DSLCallStep,
  DSLIfStep,
  DSLForEachStep,
} from "../method-runtime.types";
import { ASSERT_VALIDATORS } from "../native/native-registry";
import { isKnownBracketKey } from "./bracket-metadata";

/** Every step of a body, in order, `if:` and `for_each` bodies included. */
function* allSteps(steps: DSLExecutableStep[]): Generator<DSLExecutableStep> {
  for (const step of steps) {
    yield step;
    if (step.type === "if") yield* allSteps((step as DSLIfStep).body);
    else if (step.type === "for_each")
      yield* allSteps((step as DSLForEachStep).body);
  }
}

export function extractInvokeTargets(parsed: ParsedMethodDSL): string[] {
  const targets: Set<string> = new Set();
  for (const step of allSteps(parsed.steps))
    if (step.type === "call") targets.add((step as DSLCallStep).methodName);
  return Array.from(targets);
}

/**
 * What a parsed body uses that the interpreter doesn't know (#1327): a
 * bracket key on a fact step (which the interpreter would skip, writing
 * nothing for it) and an `assert:` validator (which would fail only when the
 * step runs). Stored bodies are parsed leniently on every invoke, so this
 * runs only when a method is authored.
 */
export function lintMethodDSL(parsed: ParsedMethodDSL): string[] {
  const problems = new Set<string>();
  for (const step of allSteps(parsed.steps)) {
    if (step.type === "fact" || step.type === "factCapture") {
      for (const key of Object.keys(step.metadata ?? {}))
        if (!isKnownBracketKey(key))
          problems.add(
            `Unknown bracket key [${key}=…]: the interpreter would ignore it`,
          );
    } else if (
      step.type === "assert" &&
      !(step.validator in ASSERT_VALIDATORS)
    ) {
      problems.add(`Unknown assert validator '${step.validator}'`);
    }
  }
  return [...problems];
}
