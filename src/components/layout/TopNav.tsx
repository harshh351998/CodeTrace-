import React from 'react';
import { AlertCircle, CheckCircle2, Clock, Loader2, Moon, Play, Sun } from 'lucide-react';
import { ExecutionStatus } from '../../trace/models/trace';
import { ActionTooltip } from '../ui/ActionTooltip';
import { ThemeMode } from '../../App';

export type AppPage = 'playground' | 'about';

interface TopNavProps {
  activePage: AppPage;
  onSelectPage: (page: AppPage) => void;
  status?: ExecutionStatus;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onRun?: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  activePage,
  onSelectPage,
  status = 'Ready',
  theme,
  onToggleTheme,
  onRun,
}) => {
  return (
    <header className="h-11 shrink-0 w-full min-w-0 bg-white dark:bg-[#0F141F] border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 flex items-center justify-between gap-3 sm:gap-6">
      <div className="flex items-center gap-7 min-w-0">
        <button
          type="button"
          onClick={() => onSelectPage('playground')}
          className="font-display text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded"
        >
          CodeTrace
        </button>

        <nav aria-label="Primary navigation" className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => onSelectPage('playground')}
            className={`relative py-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded ${
              activePage === 'playground'
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Playground
            {activePage === 'playground' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-600 dark:bg-sky-400" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSelectPage('about')}
            className={`relative py-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded ${
              activePage === 'about'
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            About
            {activePage === 'about' && (
              <span className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-600 dark:bg-sky-400" />
            )}
          </button>
        </nav>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {activePage === 'playground' && (
          <>
            <div className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0">
              {status === 'Running' && (
                <>
                  <Loader2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 animate-spin" />
                  <span className="text-sky-700 dark:text-sky-400">Running...</span>
                </>
              )}
              {status === 'Executed' && (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-emerald-700 dark:text-emerald-400">Executed</span>
                </>
              )}
              {status === 'Error' && (
                <>
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                  <span className="text-rose-700 dark:text-rose-400">Error</span>
                </>
              )}
              {status === 'Timeout' && (
                <>
                  <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span className="text-amber-700 dark:text-amber-400">Timeout</span>
                </>
              )}
              {status === 'Ready' && (
                <span className="text-slate-500 dark:text-slate-400">Ready</span>
              )}
            </div>

            <ActionTooltip label="Execute Python code" shortcut="R">
              <button
                type="button"
                onClick={onRun}
                disabled={status === 'Running'}
                aria-label="Run Python code"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-1"
              >
                <Play className="w-3 h-3 fill-current" />
                <span>{status === 'Running' ? 'Running...' : 'Run'}</span>
              </button>
            </ActionTooltip>
          </>
        )}

        <ActionTooltip
          label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5" />
            ) : (
              <Moon className="w-3.5 h-3.5" />
            )}
          </button>
        </ActionTooltip>
      </div>
    </header>
  );
};
