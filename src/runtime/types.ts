import { ExecutionTrace, SupportedLanguage, TestCase, TestRunResult } from '../trace/models/trace';

export interface RuntimeCapabilities {
  supportsObjectIdentity: boolean;
  supportsCallStack: boolean;
  supportsTests: boolean;
}

export interface LanguageRuntime {
  readonly language: SupportedLanguage;
  readonly capabilities: RuntimeCapabilities;
  execute(source: string, stdin?: string): Promise<ExecutionTrace>;
  runTests(source: string, tests: TestCase[]): Promise<TestRunResult[]>;
}
