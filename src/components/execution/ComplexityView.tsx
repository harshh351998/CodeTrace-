import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, X } from 'lucide-react';
import { TraceStep } from '../../trace/models/trace';
import { ComplexityAnalysis, ComplexityOperation } from '../../complexity/models/complexity';
import {
  formatConfidenceLabel,
  getConfidenceToneClass,
} from '../../complexity/formatter/complexityFormatter';
import { matchStepToComplexityOperation } from '../../complexity/controlFlow/cfgAnalysis';
import { buildComplexityNarration } from '../../trace/narration/stepNarrator';
import { ReadAloudButton } from './ReadAloudButton';

interface ComplexityViewProps {
  analysis: ComplexityAnalysis | null;
  isAnalyzing: boolean;
  isStale: boolean;
  errorMessage: string | null;
  currentStep: TraceStep | null;
  selectedOperationId: string | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSelectOperation: (op: ComplexityOperation | null) => void;
  onReanalyze: () => void;
  onClose: () => void;
}

export const ComplexityView: React.FC<ComplexityViewProps> = ({
  analysis,
  isAnalyzing,
  isStale,
  errorMessage,
  currentStep,
  selectedOperationId,
  expanded,
  onToggleExpanded,
  onSelectOperation,
  onReanalyze,
  onClose,
}) => {
  const [breakdownOpen, setBreakdownOpen] = useState<boolean>(true);

  const stepConnection =
    !isStale && analysis ? matchStepToComplexityOperation(currentStep, analysis) : null;

  const callStackSpace =
    analysis?.space.callStack ?? (analysis?.determined ? 'O(1)' : 'Undetermined');

  const complexityNarration = useMemo(
    () => (analysis ? buildComplexityNarration(analysis, isStale) : ''),
    [analysis, isStale]
  );

  return (
    <section
      aria-label="Complexity Analysis"
      className="shrink-0 bg-white dark:bg-[#0F141F] border-t border-slate-200 dark:border-slate-800 flex flex-col"
    >
      {/* Compact Collapsed Header: Complexity | Time | Space | Explain | Re-analyze | Close */}
      <div className="min-h-9 shrink-0 px-3 sm:px-4 py-1 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-[#111827]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Complexity
          </span>

          {isAnalyzing && !analysis ? (
            <span className="text-xs text-slate-500 dark:text-slate-400">Analyzing...</span>
          ) : errorMessage ? (
            <span className="text-xs text-rose-700 dark:text-rose-400 truncate max-w-[360px]">
              {errorMessage}
            </span>
          ) : isStale ? (
            <span className="text-xs text-amber-700 dark:text-amber-400">
              Code modified · Re-analyze
            </span>
          ) : !analysis ? (
            <span className="text-xs text-slate-500 dark:text-slate-400">Ready to analyze</span>
          ) : !analysis.determined ? (
            <span className="text-xs text-amber-700 dark:text-amber-400">
              Could not determine reliably
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                <span className="text-slate-400 dark:text-slate-500">Time:</span>
                <strong className="font-mono-code font-semibold text-slate-900 dark:text-sky-300 tabular-nums">
                  {analysis.time.worstCase}
                </strong>
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                <span className="text-slate-400 dark:text-slate-500">Space:</span>
                <strong className="font-mono-code font-semibold text-slate-900 dark:text-indigo-300 tabular-nums">
                  {analysis.space.auxiliary}
                </strong>
              </span>
              <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Static AST analysis
              </span>
              <span
                className={`hidden lg:inline text-[11px] font-medium whitespace-nowrap ${getConfidenceToneClass(
                  analysis.confidence
                )}`}
              >
                · {formatConfidenceLabel(analysis.confidence)}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {complexityNarration && (
            <ReadAloudButton
              sourceId="complexity"
              narrationText={complexityNarration}
              idleLabel="Speak"
              tooltip="Read complexity explanation aloud"
              readAriaLabel="Read complexity explanation aloud"
              compact
            />
          )}

          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
              expanded
                ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                : 'text-slate-700 dark:text-slate-200 bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-[#1A2233]'
            }`}
          >
            {expanded ? (
              <ChevronDown className="w-3 h-3" />
            ) : (
              <ChevronRight className="w-3 h-3" />
            )}
            <span>{expanded ? 'Hide Details' : 'Explain'}</span>
          </button>

          <button
            type="button"
            onClick={onReanalyze}
            disabled={isAnalyzing}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors disabled:opacity-40 whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${isAnalyzing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{isAnalyzing ? 'Analyzing...' : 'Re-analyze'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close complexity panel"
            className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Expanded Details Body (bounded height, internal scroll, never overlaps other panels) */}
      {expanded && (
        <div className="max-h-[168px] overflow-y-auto border-t border-slate-100 dark:border-slate-800 px-3 sm:px-4 py-2.5 space-y-2.5 bg-white dark:bg-[#0F141F]">
          {isAnalyzing && !analysis ? (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Analyzing source control flow...
            </div>
          ) : errorMessage ? (
            <div className="text-xs text-rose-700 dark:text-rose-400 break-words">
              {errorMessage}
            </div>
          ) : isStale ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span>
                Source code changed since the last analysis. Re-analyze without affecting your
                current step.
              </span>
              <button
                type="button"
                onClick={onReanalyze}
                className="px-2.5 py-1 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded transition-colors shrink-0"
              >
                Re-analyze Code
              </button>
            </div>
          ) : !analysis ? (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              Click Re-analyze to inspect static time and space complexity.
            </div>
          ) : !analysis.determined ? (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Complexity could not be determined confidently.
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                {analysis.confidenceReason}
              </p>
              {analysis.operations.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {analysis.operations.map((op) => (
                    <span key={op.id}>
                      {op.label} · L{op.lines[0]}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Metrics Row: Time, Space, Auxiliary, Call Stack, Input */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 text-xs">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 dark:text-slate-500">
                    Time Complexity
                  </div>
                  <div className="font-mono-code font-semibold text-slate-900 dark:text-sky-300 tabular-nums">
                    {analysis.time.worstCase}
                  </div>
                  {analysis.time.casesDiffer && analysis.time.bestCase && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Best {analysis.time.bestCase}
                      {analysis.time.averageCase ? ` · Avg ${analysis.time.averageCase}` : ''}
                    </div>
                  )}
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 dark:text-slate-500">
                    Space Complexity
                  </div>
                  <div className="font-mono-code font-semibold text-slate-900 dark:text-indigo-300 tabular-nums">
                    {analysis.space.auxiliary}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 dark:text-slate-500">
                    Auxiliary Space
                  </div>
                  <div className="font-mono-code font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {analysis.space.auxiliary}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 dark:text-slate-500">
                    Call Stack Space
                  </div>
                  <div className="font-mono-code font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {callStackSpace}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 dark:text-slate-500">Input Space</div>
                  <div className="font-mono-code font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {analysis.space.input}
                  </div>
                </div>
              </div>

              {/* WHY? + Breakdown side by side on desktop */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-7 min-w-0 space-y-1">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                    Why?
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                    <span className="font-medium text-slate-900 dark:text-slate-100">Time:</span>{' '}
                    {analysis.time.explanation}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed break-words">
                    <span className="font-medium text-slate-900 dark:text-slate-100">Space:</span>{' '}
                    {analysis.space.explanation}
                  </p>
                  {analysis.inputs.length > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-code break-words">
                      {analysis.inputs[0].estimatedSize}
                    </div>
                  )}
                  {analysis.limitations.length > 0 && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-400 break-words">
                      Note: {analysis.limitations[0]}
                    </div>
                  )}
                </div>

                <div className="md:col-span-5 md:border-l md:border-slate-200 dark:md:border-slate-800 md:pl-4 min-w-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setBreakdownOpen((v) => !v)}
                      aria-expanded={breakdownOpen}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                    >
                      {breakdownOpen ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronRight className="w-3 h-3" />
                      )}
                      <span>
                        Breakdown
                        {analysis.operations.length > 0 ? ` (${analysis.operations.length})` : ''}
                      </span>
                    </button>
                    {selectedOperationId && (
                      <button
                        type="button"
                        onClick={() => onSelectOperation(null)}
                        className="text-[11px] text-sky-700 dark:text-sky-400 hover:underline"
                      >
                        Clear highlight
                      </button>
                    )}
                  </div>

                  {breakdownOpen && (
                    <>
                      {analysis.operations.length === 0 ? (
                        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                          <span>Sequential statements</span>
                          <span className="font-mono-code font-medium text-slate-900 dark:text-slate-100">
                            O(1)
                          </span>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
                          {analysis.operations.map((op) => {
                            const isSelected = selectedOperationId === op.id;
                            const isCurrentStepMatch = stepConnection?.operation.id === op.id;
                            return (
                              <button
                                key={op.id}
                                type="button"
                                onClick={() => onSelectOperation(isSelected ? null : op)}
                                className={`w-full text-left px-2.5 py-1 flex items-center justify-between gap-2 text-xs transition-colors ${
                                  isSelected
                                    ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-950 dark:text-sky-200'
                                    : isCurrentStepMatch
                                    ? 'bg-slate-50 dark:bg-[#1A2233] text-slate-900 dark:text-slate-100'
                                    : 'bg-white dark:bg-[#131A26] hover:bg-slate-50 dark:hover:bg-[#1A2233] text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                <span className="truncate">
                                  <span className="font-medium text-slate-900 dark:text-slate-100">
                                    {op.label}
                                  </span>{' '}
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    L{op.lines[0]} · {op.countOrCost}
                                  </span>
                                </span>
                                <span className="font-mono-code font-semibold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                                  {op.complexity}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {stepConnection && (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                          <span className="truncate">
                            Current step: <strong>{stepConnection.stepSummary}</strong>
                          </span>
                          <span className="font-mono-code text-sky-700 dark:text-sky-400 shrink-0">
                            {stepConnection.contributionText}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
