import React from 'react';
import { AlertCircle, ArrowRight, Check, Clock, X } from 'lucide-react';
import { TraceStep } from '../../trace/models/trace';
import { formatRuntimeValue } from '../../trace/diff/stateDiff';
import { getCanonicalEventLabel } from '../../design/tokens';
import { getEventAccentClass, getEventIcon } from './EventBadge';
import { buildWhyExplanation } from '../../trace/diff/whyExplainer';

interface WhatHappenedProps {
  step: TraceStep | null;
  prevStep: TraceStep | null;
  hasRun: boolean;
  onJumpToError?: (lineno: number) => void;
}

export const WhatHappened: React.FC<WhatHappenedProps> = ({
  step,
  prevStep,
  hasRun,
  onJumpToError,
}) => {
  if (!hasRun || !step) {
    return (
      <div className="space-y-1">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Run your code to visualize execution.
        </p>
      </div>
    );
  }

  const { eventType, detail, sourceLine, lineno, objects } = step;
  const canonical = getCanonicalEventLabel(eventType);
  const accentClass = getEventAccentClass(eventType);
  const whyText = buildWhyExplanation(step, prevStep);

  // Condition evaluation card with real operands and branch
  if (eventType === 'ConditionEvaluated') {
    const passed = Boolean(detail.result);
    const cmp = detail.comparison;
    const branchLabel =
      detail.branch === 'if'
        ? 'if'
        : detail.branch === 'loop'
        ? 'loop body'
        : detail.branch === 'else'
        ? 'else'
        : 'skipped';

    return (
      <div className="space-y-1.5">
        <div className="rounded-md border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-[#161E2E] px-3 py-1.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <code className="font-mono-code text-xs text-slate-500 dark:text-slate-400">
              {detail.expression || sourceLine}
            </code>
            {cmp ? (
              <div className="inline-flex items-center gap-1.5 font-mono-code text-xs font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-[#0D1117] border border-slate-200 dark:border-slate-700 px-2 py-0.5 rounded">
                <span>{cmp.leftVal}</span>
                <span className="text-slate-400 dark:text-slate-500">{cmp.op}</span>
                <span>{cmp.rightVal}</span>
              </div>
            ) : detail.evaluated ? (
              <span className="font-mono-code text-xs font-semibold text-slate-900 dark:text-slate-100">
                {detail.evaluated}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold border ${
                passed
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
              }`}
            >
              {passed ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
              <span>{passed ? 'TRUE' : 'FALSE'}</span>
            </span>
            {detail.branch && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Branch taken:{' '}
                <span className="font-mono-code font-medium text-slate-800 dark:text-slate-200">
                  {branchLabel}
                </span>
              </span>
            )}
          </div>
        </div>

        {whyText && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-medium text-slate-500 dark:text-slate-400">Why? </span>
            {whyText}
          </p>
        )}
      </div>
    );
  }

  // Loop iteration compact indicator
  if (eventType === 'LoopIteration') {
    const targetValText = detail.targetValue
      ? formatRuntimeValue(detail.targetValue, objects)
      : undefined;
    const bindingSummary =
      detail.targetBindings && detail.targetBindings.length > 0
        ? detail.targetBindings
            .map((b) => `${b.name} = ${formatRuntimeValue(b.value, objects)}`)
            .join(', ')
        : detail.target && targetValText !== undefined
        ? `${detail.target} = ${targetValText}`
        : null;
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
            {getEventIcon(eventType, 'w-3.5 h-3.5 text-slate-600 dark:text-slate-300')}
            <span>
              Iteration {detail.iteration}
              {detail.total != null ? ` / ${detail.total}` : ''}
            </span>
          </span>
          {bindingSummary && (
            <span className="font-mono-code text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-[#1A2233] px-1.5 py-0.5 rounded">
              {bindingSummary}
            </span>
          )}
        </div>
        {whyText && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-medium text-slate-500 dark:text-slate-400">Why? </span>
            {whyText}
          </p>
        )}
      </div>
    );
  }

  // Function call
  if (eventType === 'FunctionCalled') {
    const argsStr = (detail.args ?? [])
      .map((a) => `${a.name} = ${formatRuntimeValue(a.value, objects)}`)
      .join(', ');
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`inline-flex items-center gap-1 font-medium ${accentClass}`}>
            {getEventIcon(eventType)}
            <span>Called</span>
          </span>
          <code className="font-mono-code font-semibold text-slate-900 dark:text-slate-100">
            {detail.functionName}(
            {(detail.args ?? []).map((a) => formatRuntimeValue(a.value, objects)).join(', ')})
          </code>
          {argsStr && (
            <span className="font-mono-code text-[11px] text-slate-500 dark:text-slate-400">
              · {argsStr}
            </span>
          )}
        </div>
        {whyText && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-medium text-slate-500 dark:text-slate-400">Why? </span>
            {whyText}
          </p>
        )}
      </div>
    );
  }

  // Function return
  if (eventType === 'FunctionReturned') {
    const retText = detail.returnValue ? formatRuntimeValue(detail.returnValue, objects) : 'None';
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`inline-flex items-center gap-1 font-medium ${accentClass}`}>
            {getEventIcon(eventType)}
            <span>{detail.functionName}() returned</span>
          </span>
          <span className="font-mono-code font-semibold text-slate-900 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 rounded">
            {retText}
          </span>
        </div>
        {whyText && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-medium text-slate-500 dark:text-slate-400">Why? </span>
            {whyText}
          </p>
        )}
      </div>
    );
  }

  // Output written
  if (eventType === 'OutputWritten') {
    const outText = (detail.output ?? step.stdoutDelta ?? '').trimEnd();
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="rounded-md border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/80 dark:bg-emerald-950/40 px-3 py-1 flex items-center gap-2.5">
            <span className={`inline-flex items-center gap-1 font-medium ${accentClass}`}>
              {getEventIcon(eventType)}
              <span>Output</span>
            </span>
            <span className="font-mono-code text-sm font-semibold text-emerald-950 dark:text-emerald-200">
              {outText || '(empty line)'}
            </span>
          </div>
          {detail.bindings && detail.bindings.length > 0 && (
            <span className="font-mono-code text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-[#1A2233] px-2 py-1 rounded">
              {detail.bindings.map((b) => `${b.name} = ${b.repr}`).join(' · ')}
            </span>
          )}
        </div>
        {whyText && (
          <p className="text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-medium text-slate-500 dark:text-slate-400">Why? </span>
            {whyText}
          </p>
        )}
      </div>
    );
  }

  // Timeout vs Exception / Error
  if (eventType === 'Timeout') {
    return (
      <div className="rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/35 px-3 py-1.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {detail.type === 'StepLimitExceeded' ? 'Step Limit Exceeded' : 'Runtime Timeout'} · Line {lineno}
            </span>
          </div>
          {onJumpToError && (
            <button
              type="button"
              onClick={() => onJumpToError(lineno)}
              className="text-xs font-medium text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap shrink-0"
            >
              Jump to error
            </button>
          )}
        </div>
        <div className="text-xs text-amber-900 dark:text-amber-200">{detail.message}</div>
      </div>
    );
  }

  if (eventType === 'ExceptionThrown' || eventType === 'RuntimeError') {
    const sub = detail.subscripts?.[0];
    return (
      <div className="rounded-md border border-rose-200 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/35 px-3 py-1.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-800 dark:text-rose-300">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {detail.type || 'RuntimeError'} · Line {lineno}
            </span>
          </div>
          {onJumpToError && (
            <button
              type="button"
              onClick={() => onJumpToError(lineno)}
              className="text-xs font-medium text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap shrink-0"
            >
              Jump to line {lineno}
            </button>
          )}
        </div>
        <div className="text-xs text-rose-900 dark:text-rose-200">{detail.message}</div>
        {detail.type === 'IndexError' && sub && (
          <div className="font-mono-code text-[11px] text-rose-800 dark:text-rose-300 flex flex-wrap gap-3 pt-0.5">
            <span>Requested index: {String(sub.index)}</span>
            {sub.availableRange && <span>Available indexes: {sub.availableRange}</span>}
            <span>List length: {String(sub.length ?? '?')}</span>
          </div>
        )}
      </div>
    );
  }

  // Assignment / Mutation / Expression (with optional sub-expression steps)
  const exprSteps = detail.exprSteps;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`inline-flex items-center gap-1 font-medium ${accentClass}`}>
          {getEventIcon(eventType)}
          <span>{canonical}</span>
        </span>
        <code className="font-mono-code text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-[#1A2233] px-1.5 py-0.5 rounded truncate max-w-full">
          {sourceLine}
        </code>
      </div>

      {exprSteps && exprSteps.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-code text-slate-600 dark:text-slate-300">
          {exprSteps.map((es, idx) => (
            <React.Fragment key={`${es.expr}-${idx}`}>
              {idx > 0 && <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500" />}
              <span className="bg-slate-50 dark:bg-[#161E2E] border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 rounded">
                {es.substituted} ={' '}
                <strong className="text-slate-900 dark:text-slate-100">{es.result}</strong>
              </span>
            </React.Fragment>
          ))}
        </div>
      )}

      {whyText && (
        <p className="text-[11px] text-slate-600 dark:text-slate-300">
          <span className="font-medium text-slate-500 dark:text-slate-400">Why? </span>
          {whyText}
        </p>
      )}
    </div>
  );
};
