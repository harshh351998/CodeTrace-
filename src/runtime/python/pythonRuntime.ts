import { LanguageRuntime } from '../types';
import { ExecutionTrace, TestCase, TestRunResult } from '../../trace/models/trace';
import { normalizePythonTrace, RawPythonTraceResponse } from '../../trace/normalizer/pythonNormalizer';
import { apiPostJson } from '../../config/api';

interface RawTestResult {
  id: string;
  name: string;
  stdin: string;
  expectedOutput: string;
  actualOutput: string;
  status: 'Executed' | 'Error' | 'Timeout';
  passed: boolean;
  trace: RawPythonTraceResponse;
}

export class PythonRuntimeAdapter implements LanguageRuntime {
  readonly language = 'python' as const;
  readonly capabilities = {
    supportsObjectIdentity: true,
    supportsCallStack: true,
    supportsTests: true,
  };

  async execute(source: string, stdin = ''): Promise<ExecutionTrace> {
    const raw = await apiPostJson<RawPythonTraceResponse>('/api/execute', {
      language: 'python',
      source,
      stdin,
    });
    return normalizePythonTrace(raw);
  }

  async runTests(source: string, tests: TestCase[]): Promise<TestRunResult[]> {
    const data = await apiPostJson<{ results: RawTestResult[] }>(
      '/api/tests',
      { source, tests },
      30000
    );
    const list = Array.isArray(data.results) ? data.results : [];
    return list.map((r) => ({
      ...r,
      trace: normalizePythonTrace(r.trace),
    }));
  }
}

export const pythonRuntime = new PythonRuntimeAdapter();
