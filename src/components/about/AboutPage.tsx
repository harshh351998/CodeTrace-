import React from 'react';

interface AboutPageProps {
  onBackToPlayground: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onBackToPlayground }) => {
  return (
    <main className="flex-1 overflow-y-auto bg-[#F8FAFC] dark:bg-[#090D16] px-6 py-12">
      <div className="max-w-2xl mx-auto space-y-8">
        <div className="space-y-3">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Understand how Python actually executes
          </h1>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            CodeTrace runs your Python source through a real Python 3 runtime, captures normalized execution events step by step, and lets you replay how variables, object references, collections, and stack frames evolve.
          </p>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-6 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
              Real execution, zero simulation
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Clicking Run executes your program once inside an isolated Python environment with timeouts and step limits. Stepping forward, backward, or scrubbing the timeline replays the captured runtime trace instantaneously.
            </p>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
              Object identity & references
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Python variables hold references to objects in memory. When two variables point to the same list or dictionary, CodeTrace keeps a single stable node and draws both arrows to it so aliasing and in-place mutations are immediately visible.
            </p>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
              Call stack & recursion
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Every function call pushes its own frame with local arguments onto the stack, and every return unwinds it with the actual evaluated return value.
            </p>
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={onBackToPlayground}
            className="px-4 py-2 text-sm font-medium text-white bg-sky-600 rounded-md hover:bg-sky-700 dark:hover:bg-sky-500 transition-colors"
          >
            Open Playground
          </button>
        </div>
      </div>
    </main>
  );
};
