export type ComplexityLanguage = 'python' | 'csharp' | 'javascript' | 'java' | 'cpp';

export type ComplexityConfidence = 'high' | 'medium' | 'needs_review';

export type ComplexityOperationKind =
  | 'loop'
  | 'nested_loop'
  | 'condition'
  | 'assignment'
  | 'function_call'
  | 'recursion'
  | 'collection_op'
  | 'object_creation'
  | 'auxiliary_storage'
  | 'sorting';

export interface ComplexityOperation {
  id: string;
  kind: ComplexityOperationKind;
  label: string;
  countOrCost: string;
  complexity: string;
  detail: string;
  lines: number[];
  nestingDepth: number;
}

export interface ComplexitySourceLocation {
  label: string;
  startLine: number;
  endLine: number;
  complexity: string;
}

export interface ComplexityInputInfo {
  name: string;
  estimatedSize: string;
  kind: 'collection' | 'numeric' | 'string';
}

export interface ComplexitySpaceDetail {
  auxiliary: string;
  callStack?: string;
  input: string;
  inputVariables: Array<{ name: string; complexity: string }>;
  auxiliaryVariables: Array<{ name: string; complexity: string }>;
  explanation: string;
}

export interface ComplexityTimeDetail {
  bestCase: string | null;
  averageCase: string | null;
  worstCase: string;
  casesDiffer: boolean;
  explanation: string;
}

export interface ComplexityAnalysis {
  language: ComplexityLanguage;
  determined: boolean;
  time: ComplexityTimeDetail;
  space: ComplexitySpaceDetail;
  inputs: ComplexityInputInfo[];
  operations: ComplexityOperation[];
  sourceLocations: ComplexitySourceLocation[];
  confidence: ComplexityConfidence;
  confidenceReason: string;
  limitations: string[];
  analyzedSourceHash: string;
}

export interface LanguageComplexityAnalyzer {
  readonly language: ComplexityLanguage;
  readonly supported: boolean;
  analyze(source: string, runtimeHint?: RuntimeComplexityHint | null): Promise<ComplexityAnalysis>;
}

export interface RuntimeComplexityHint {
  stepCount: number;
  observedCollectionLengths: Record<string, number>;
  maxCallStackDepth: number;
  executedLines: number[];
}
