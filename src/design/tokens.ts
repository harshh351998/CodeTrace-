import { TraceEventType } from '../trace/models/trace';

export type CanonicalEventCategory =
  | 'Assignment'
  | 'Reference Assignment'
  | 'Condition'
  | 'Expression'
  | 'Loop Iteration'
  | 'Function Call'
  | 'Function Return'
  | 'Collection Mutation'
  | 'Output'
  | 'Exception';

export const DESIGN_TOKENS = {
  colors: {
    canvas: '#F8FAFC',
    surface: '#FFFFFF',
    border: '#E2E8F0',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    textMuted: '#94A3B8',
    accent: '#0284C7',
    success: '#059669',
    warning: '#D97706',
    error: '#DC2626',
    callAccent: '#4F46E5',
  },
  motion: {
    fastMs: 160,
    ease: [0.16, 1, 0.3, 1] as const,
  },
} as const;

export function getCanonicalEventLabel(eventType: TraceEventType): CanonicalEventCategory {
  switch (eventType) {
    case 'VariableCreated':
    case 'VariableUpdated':
    case 'VariableDeleted':
      return 'Assignment';
    case 'ReferenceAssigned':
      return 'Reference Assignment';
    case 'ConditionEvaluated':
      return 'Condition';
    case 'LoopIteration':
      return 'Loop Iteration';
    case 'FunctionCalled':
      return 'Function Call';
    case 'FunctionReturned':
      return 'Function Return';
    case 'CollectionElementAdded':
    case 'CollectionElementRemoved':
    case 'CollectionElementUpdated':
    case 'ObjectMutated':
      return 'Collection Mutation';
    case 'OutputWritten':
      return 'Output';
    case 'ExceptionThrown':
    case 'RuntimeError':
    case 'Timeout':
      return 'Exception';
    case 'ProgramStarted':
    case 'ProgramFinished':
    case 'ObjectCreated':
    case 'ExpressionEvaluated':
    default:
      return 'Expression';
  }
}
