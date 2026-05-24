import type {
  ParsedMethodDSL,
  DSLExecutableStep,
  DSLCallStep,
  DSLIfStep,
  DSLForEachStep,
} from '../method-runtime.types';

export function extractInvokeTargets(parsed: ParsedMethodDSL): string[] {
  const targets: Set<string> = new Set();

  function walkSteps(steps: DSLExecutableStep[]) {
    for (const step of steps) {
      if (step.type === 'call') {
        targets.add((step as DSLCallStep).methodName);
      } else if (step.type === 'if') {
        walkSteps((step as DSLIfStep).body);
      } else if (step.type === 'for_each') {
        walkSteps((step as DSLForEachStep).body);
      }
    }
  }

  walkSteps(parsed.steps);
  return Array.from(targets);
}
