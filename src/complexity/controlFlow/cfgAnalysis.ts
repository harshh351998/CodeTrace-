import { ExecutionTrace, TraceStep } from '../../trace/models/trace';
import {
  ComplexityAnalysis,
  ComplexityOperation,
  RuntimeComplexityHint,
} from '../models/complexity';

export function hashSourceCode(source: string): string {
  let hash = 2166136261;
  for (let i = 0; i < source.length; i++) {
    hash ^= source.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Extracts non-binding runtime supporting evidence from an ExecutionTrace.
 * Never overrides symbolic Big-O (e.g., never turns O(n) into O(5)).
 */
export function extractRuntimeComplexityHint(
  trace: ExecutionTrace | null
): RuntimeComplexityHint | null {
  if (!trace || trace.steps.length === 0) return null;

  const observedCollectionLengths: Record<string, number> = {};
  let maxCallStackDepth = 1;
  const executedLinesSet = new Set<number>();

  for (const step of trace.steps) {
    executedLinesSet.add(step.lineno);
    if (step.frames.length > maxCallStackDepth) {
      maxCallStackDepth = step.frames.length;
    }
    for (const frame of step.frames) {
      for (const [varName, val] of Object.entries(frame.variables)) {
        if (val.kind === 'ref') {
          const obj = step.objects[val.objectId];
          if (obj && obj.length !== null && !(varName in observedCollectionLengths)) {
            observedCollectionLengths[varName] = obj.length;
          }
        }
      }
    }
  }

  return {
    stepCount: trace.steps.length,
    observedCollectionLengths,
    maxCallStackDepth,
    executedLines: Array.from(executedLinesSet),
  };
}

export interface StepComplexityConnection {
  operation: ComplexityOperation;
  stepSummary: string;
  contributionText: string;
}

/**
 * Matches the currently selected trace step against static operations
 * without changing the overall static complexity.
 */
export function matchStepToComplexityOperation(
  step: TraceStep | null,
  analysis: ComplexityAnalysis | null
): StepComplexityConnection | null {
  if (!step || !analysis || !analysis.determined || analysis.operations.length === 0) {
    return null;
  }

  const matching = analysis.operations.filter((op) => op.lines.includes(step.lineno));
  if (matching.length === 0) return null;

  // Prefer deepest/most specific operation containing this line
  const sorted = [...matching].sort((a, b) => {
    if (b.nestingDepth !== a.nestingDepth) return b.nestingDepth - a.nestingDepth;
    const priority = (k: ComplexityOperation['kind']) => {
      if (k === 'sorting') return 5;
      if (k === 'recursion') return 4;
      if (k === 'nested_loop') return 3;
      if (k === 'loop') return 2;
      if (k === 'auxiliary_storage') return 2;
      return 1;
    };
    return priority(b.kind) - priority(a.kind);
  });

  const op = sorted[0];

  if (step.eventType === 'LoopIteration' || op.kind === 'nested_loop' || op.kind === 'loop') {
    const isNested = op.kind === 'nested_loop' || op.nestingDepth > 1;
    return {
      operation: op,
      stepSummary: isNested ? 'Inner Loop Iteration' : 'Loop Iteration',
      contributionText: isNested
        ? `Part of ${op.complexity} nested iteration`
        : `Part of ${op.complexity} loop`,
    };
  }

  if (op.kind === 'recursion' || step.eventType === 'FunctionCalled') {
    return {
      operation: op,
      stepSummary: step.eventType === 'FunctionCalled' ? 'Recursive / Function Call' : op.label,
      contributionText: `Part of ${op.complexity} call structure`,
    };
  }

  if (step.eventType === 'ConditionEvaluated' || op.kind === 'condition') {
    return {
      operation: op,
      stepSummary: 'Condition Check',
      contributionText: `Evaluated inside ${op.complexity} scope`,
    };
  }

  return {
    operation: op,
    stepSummary: op.label,
    contributionText: `Contributes ${op.complexity} (${op.countOrCost})`,
  };
}
