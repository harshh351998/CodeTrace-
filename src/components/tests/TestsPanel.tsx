import React, { useState } from 'react';
import { Check, Play, Plus, Trash2, X } from 'lucide-react';
import { ExecutionTrace, TestCase, TestRunResult } from '../../trace/models/trace';

interface TestsPanelProps {
  tests: TestCase[];
  results: Record<string, TestRunResult>;
  isRunningTests: boolean;
  onAddTest: (test: TestCase) => void;
  onDeleteTest: (id: string) => void;
  onRunTest: (test: TestCase) => void;
  onRunAllTests: () => void;
  onInspectTrace: (trace: ExecutionTrace, label: string) => void;
}

export const TestsPanel: React.FC<TestsPanelProps> = ({
  tests,
  results,
  isRunningTests,
  onAddTest,
  onDeleteTest,
  onRunTest,
  onRunAllTests,
  onInspectTrace,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [stdin, setStdin] = useState('');
  const [expectedOutput, setExpectedOutput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onAddTest({
      id: `test-${Date.now()}`,
      name: name.trim(),
      stdin,
      expectedOutput,
    });
    setName('');
    setStdin('');
    setExpectedOutput('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-[#1A2233] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Test</span>
          </button>
          <button
            type="button"
            disabled={tests.length === 0 || isRunningTests}
            onClick={onRunAllTests}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-sky-600 rounded hover:bg-sky-700 dark:hover:bg-sky-500 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3 h-3" />
            <span>{isRunningTests ? 'Running...' : 'Run All Tests'}</span>
          </button>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {tests.length} {tests.length === 1 ? 'test' : 'tests'}
        </span>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="p-3 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#131A26] grid grid-cols-1 md:grid-cols-3 gap-3"
        >
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
              Test Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Positive numbers"
              required
              className="w-full px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:border-sky-500 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
              Input (stdin, optional)
            </label>
            <textarea
              rows={2}
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              placeholder="Lines read by input()"
              className="w-full px-2.5 py-1.5 font-mono-code text-xs text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:border-sky-500 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
              Expected Output (stdout)
            </label>
            <textarea
              rows={2}
              value={expectedOutput}
              onChange={(e) => setExpectedOutput(e.target.value)}
              placeholder="Expected stdout"
              className="w-full px-2.5 py-1.5 font-mono-code text-xs text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus:border-sky-500 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
          </div>
          <div className="md:col-span-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1 text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3 py-1 text-xs font-medium text-white bg-slate-900 dark:bg-sky-600 rounded hover:bg-slate-800 dark:hover:bg-sky-500"
            >
              Save Test
            </button>
          </div>
        </form>
      )}

      {tests.length === 0 ? (
        <p className="text-xs text-slate-400 dark:text-slate-500">
          No tests added yet. Add a test with expected stdout to verify your code and inspect its execution trace.
        </p>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-[#0F141F]">
          {tests.map((test) => {
            const res = results[test.id];
            return (
              <div
                key={test.id}
                className="p-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-900 dark:text-slate-100">{test.name}</span>
                    {res && (
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          res.passed
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-700 dark:text-rose-400'
                        }`}
                      >
                        {res.passed ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                        {res.passed ? 'PASS' : 'FAIL'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-code text-[11px] text-slate-500 dark:text-slate-400">
                    {test.stdin && <span>stdin: {JSON.stringify(test.stdin)}</span>}
                    <span>expected: {JSON.stringify(test.expectedOutput.trimEnd())}</span>
                    {res && (
                      <span
                        className={
                          res.passed
                            ? 'text-slate-700 dark:text-slate-200'
                            : 'text-rose-700 dark:text-rose-400'
                        }
                      >
                        actual: {JSON.stringify(res.actualOutput.trimEnd())}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {res && res.trace && (
                    <button
                      type="button"
                      onClick={() => onInspectTrace(res.trace, test.name)}
                      className="px-2 py-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 rounded transition-colors whitespace-nowrap"
                    >
                      Inspect Trace
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRunningTests}
                    onClick={() => onRunTest(test)}
                    className="px-2 py-1 text-xs text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-[#1A2233] disabled:opacity-40 whitespace-nowrap"
                  >
                    Run
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTest(test.id)}
                    aria-label={`Delete test ${test.name}`}
                    className="p-1 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 rounded transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
