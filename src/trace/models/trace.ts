export type SupportedLanguage = 'python';

export type ExecutionStatus = 'Ready' | 'Running' | 'Executed' | 'Error' | 'Timeout';

export type TraceEventType =
  | 'ProgramStarted'
  | 'ProgramFinished'
  | 'VariableCreated'
  | 'VariableUpdated'
  | 'VariableDeleted'
  | 'ReferenceAssigned'
  | 'ExpressionEvaluated'
  | 'ConditionEvaluated'
  | 'FunctionCalled'
  | 'FunctionReturned'
  | 'LoopIteration'
  | 'ObjectCreated'
  | 'ObjectMutated'
  | 'CollectionElementAdded'
  | 'CollectionElementRemoved'
  | 'CollectionElementUpdated'
  | 'OutputWritten'
  | 'RuntimeError'
  | 'ExceptionThrown'
  | 'Timeout';

export type RuntimeValue =
  | {
      kind: 'primitive';
      type: string;
      repr: string;
      value: string | number | boolean | null;
    }
  | {
      kind: 'ref';
      objectId: string;
    };

export interface CollectionElement {
  index: number;
  value: RuntimeValue;
}

export interface DictEntry {
  key: string;
  value: RuntimeValue;
}

export interface ObjectAttribute {
  name: string;
  value: RuntimeValue;
}

export interface HeapObject {
  id: string;
  kind: 'list' | 'dict' | 'set' | 'tuple' | 'function' | 'instance';
  typeName: string;
  label: string;
  length: number | null;
  elements: CollectionElement[] | null;
  entries: DictEntry[] | null;
  attributes: ObjectAttribute[] | null;
  truncated: boolean;
  omittedCount: number;
  preview: string;
  unreferenced?: boolean;
  createdAtStep?: number;
  lastChangedStep?: number;
}

export interface StackFrame {
  frameId: string;
  name: string;
  lineno: number;
  isGlobal: boolean;
  variables: Record<string, RuntimeValue>;
}

export interface StateDiffEntry {
  kind:
    | 'VariableCreated'
    | 'VariableUpdated'
    | 'VariableDeleted'
    | 'ReferenceAssigned'
    | 'ObjectCreated'
    | 'ObjectMutated'
    | 'CollectionElementAdded'
    | 'CollectionElementRemoved'
    | 'CollectionElementUpdated';
  frameId?: string;
  frameName?: string;
  variable?: string;
  objectId?: string;
  label?: string;
  objectKind?: string;
  key?: string;
  index?: number;
  before?: RuntimeValue | null;
  after?: RuntimeValue | null;
}

export interface ConditionBinding {
  name: string;
  repr: string;
}

export interface ConditionComparison {
  leftExpr: string;
  leftVal: string;
  op: string;
  rightExpr: string;
  rightVal: string;
}

export interface ExprEvalStep {
  expr: string;
  substituted: string;
  result: string;
}

export interface SubscriptDiagnostic {
  target: string;
  index: string | number;
  length: number | null;
  availableRange?: string | null;
}

export interface StepDetail {
  expression?: string;
  kind?: 'If' | 'While';
  bindings?: ConditionBinding[];
  evaluated?: string | null;
  comparison?: ConditionComparison | null;
  exprSteps?: ExprEvalStep[];
  result?: boolean;
  branch?: 'if' | 'else' | 'loop' | 'skipped';
  iteration?: number;
  total?: number | null;
  target?: string;
  iterSrc?: string;
  targetValue?: RuntimeValue | null;
  targetBindings?: Array<{ name: string; value: RuntimeValue }>;
  functionName?: string;
  args?: Array<{ name: string; value: RuntimeValue }>;
  returnValue?: RuntimeValue;
  output?: string;
  type?: string;
  message?: string;
  lineno?: number;
  subscripts?: SubscriptDiagnostic[];
}

export interface TraceStep {
  step: number;
  eventType: TraceEventType;
  lineno: number;
  sourceLine: string;
  activeFrameId: string;
  frames: StackFrame[];
  objects: Record<string, HeapObject>;
  diffs: StateDiffEntry[];
  stdout: string;
  stdoutDelta: string;
  detail: StepDetail;
}

export interface RuntimeErrorInfo {
  type: string;
  message: string;
  lineno: number;
  offset?: number;
  subscripts?: SubscriptDiagnostic[];
}

export interface ExecutionTrace {
  executionId: string;
  language: SupportedLanguage;
  status: 'Executed' | 'Error' | 'Timeout';
  steps: TraceStep[];
  stdout: string;
  error: RuntimeErrorInfo | null;
}

export interface TestCase {
  id: string;
  name: string;
  stdin: string;
  expectedOutput: string;
}

export interface TestRunResult {
  id: string;
  name: string;
  stdin: string;
  expectedOutput: string;
  actualOutput: string;
  status: 'Executed' | 'Error' | 'Timeout';
  passed: boolean;
  trace: ExecutionTrace;
}
