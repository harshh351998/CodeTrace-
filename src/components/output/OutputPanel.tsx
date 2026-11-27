import React from 'react';
import { AlertCircle } from 'lucide-react';
import { RuntimeErrorInfo } from '../../trace/models/trace';

interface OutputPanelProps {
  stdout: string;
  error: RuntimeErrorInfo | null;
  hasRun: boolean;
  onJumpToError: (lineno: number) => void;
}

export const OutputPanel: React.FC<OutputPanelProps> = ({
  stdout,
  error,
  hasRun,
  onJumpToError,
}) => {
  if (!hasRun) {
    return <div className="text-xs text-slate-400 dark:text-slate-500">No output yet.</div>;
  }

  return (
    <div className="space-y-3">
      {stdout ? (
        <pre className="font-mono-code text-xs text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-[#131A26] border border-slate-200 dark:border-slate-800 rounded p-3 whitespace-pre-wrap break-words">
          {stdout}
        </pre>
      ) : (
        !error && <div className="text-xs text-slate-400 dark:text-slate-500">No output yet.</div>
      )}

      {error && (
        <div
          role="alert"
          className="p-3 rounded border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/40 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Execution failed</span>
              <span className="text-rose-400 dark:text-rose-500">·</span>
              <span className="font-mono-code">
                {error.type}
                {error.lineno > 0 ? ` · Line ${error.lineno}` : ''}
              </span>
            </div>
            {error.lineno > 0 && (
              <button
                type="button"
                onClick={() => onJumpToError(error.lineno)}
                className="text-xs font-medium text-rose-700 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0"
              >
                Jump to error
              </button>
            )}
          </div>
          <div className="font-mono-code text-xs text-rose-900 dark:text-rose-200 break-words">
            {error.message}
          </div>
          {error.type === 'IndexError' && error.subscripts && error.subscripts.length > 0 && (
            <div className="text-xs text-rose-800 dark:text-rose-300 pt-1 flex flex-wrap gap-4 font-mono-code">
              <span>Requested index: {String(error.subscripts[0].index)}</span>
              <span>List length: {String(error.subscripts[0].length ?? '?')}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
