import React from 'react';
import { ArrowRight, Pin, PinOff } from 'lucide-react';
import { StackFrame, TraceStep } from '../../trace/models/trace';
import { buildReadableDiffs, formatRuntimeValue } from '../../trace/diff/stateDiff';

interface WhatChangedProps {
  step: TraceStep | null;
  selectedFrameId: string | null;
  onSelectFrame: (frameId: string) => void;
  onSelectObject: (objectId: string) => void;
  pinnedVars: string[];
  onTogglePin: (varName: string) => void;
  compact?: boolean;
}

export const WhatChanged: React.FC<WhatChangedProps> = ({
  step,
  selectedFrameId,
  onSelectFrame,
  onSelectObject,
  pinnedVars,
  onTogglePin,
  compact = false,
}) => {
  if (!step) {
    return (
      <div className="text-xs text-slate-400 dark:text-slate-500">
        {compact ? 'No changes yet' : 'No execution step selected.'}
      </div>
    );
  }

  const diffs = buildReadableDiffs(step);
  const activeFrame: StackFrame | undefined =
    step.frames.find((f) => f.frameId === (selectedFrameId ?? step.activeFrameId)) ??
    step.frames[step.frames.length - 1];

  // Compact mode inside Current Step panel
  if (compact) {
    if (diffs.length === 0) {
      return <span className="text-xs text-slate-500 dark:text-slate-400">No state change</span>;
    }
    return (
      <div className="space-y-1.5">
        {diffs.slice(0, 3).map((d) => (
          <div key={d.id} className="space-y-0.5 text-xs">
            <div className="flex flex-wrap items-center gap-x-1.5">
              {d.objectId ? (
                <button
                  type="button"
                  onClick={() => onSelectObject(d.objectId!)}
                  className="font-mono-code font-semibold text-slate-900 dark:text-slate-100 hover:text-sky-700 dark:hover:text-sky-400 underline decoration-slate-300 dark:decoration-slate-600"
                >
                  {d.title}
                </button>
              ) : (
                <span className="font-mono-code font-semibold text-slate-900 dark:text-slate-100">
                  {d.title}
                </span>
              )}
              {d.beforeText !== undefined && (
                <>
                  <span className="font-mono-code text-slate-400 dark:text-slate-500">
                    {d.beforeText}
                  </span>
                  <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                </>
              )}
              <span
                className={`font-mono-code font-semibold px-1.5 py-0.5 rounded ${
                  d.category === 'mutation'
                    ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/80'
                    : 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/80'
                }`}
              >
                {d.afterText}
              </span>
            </div>
            {d.referencedBy && d.referencedBy.length > 0 && (
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                <span className="text-slate-400 dark:text-slate-500">Referenced by: </span>
                <span className="font-mono-code font-medium text-slate-800 dark:text-slate-200">
                  {d.referencedBy.join(', ')}
                </span>
              </div>
            )}
            {d.note && <div className="text-[11px] text-slate-500 dark:text-slate-400">{d.note}</div>}
          </div>
        ))}
        {diffs.length > 3 && (
          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            +{diffs.length - 3} more changes
          </span>
        )}
      </div>
    );
  }

  // Bottom tab view: compact adaptive layout (collapses empty sections cleanly)
  const frameEntries = activeFrame ? Object.entries(activeFrame.variables) : [];
  const hasMultipleFrames = step.frames.length > 1;

  return (
    <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
      {/* State Changes */}
      <div className={diffs.length > 0 ? 'min-w-[210px] flex-1 space-y-1' : 'shrink-0'}>
        {diffs.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              State Changes:
            </span>
            <span>None</span>
          </div>
        ) : (
          <>
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              State Changes
            </div>
            <ul className="space-y-1">
              {diffs.map((d) => (
                <li
                  key={d.id}
                  className="text-xs py-0.5 border-b border-slate-100 dark:border-slate-800 last:border-b-0 flex flex-col gap-0.5"
                >
                  <div className="flex flex-wrap items-center gap-x-1.5">
                    {d.objectId ? (
                      <button
                        type="button"
                        onClick={() => onSelectObject(d.objectId!)}
                        className="font-mono-code font-medium text-slate-900 dark:text-slate-100 hover:text-sky-700 dark:hover:text-sky-400 underline decoration-slate-300 dark:decoration-slate-600"
                      >
                        {d.title}
                      </button>
                    ) : (
                      <span className="font-mono-code font-medium text-slate-900 dark:text-slate-100">
                        {d.title}
                      </span>
                    )}
                    {d.beforeText !== undefined && (
                      <>
                        <span className="font-mono-code text-slate-400 dark:text-slate-500">
                          {d.beforeText}
                        </span>
                        <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                      </>
                    )}
                    <span
                      className={`font-mono-code font-semibold px-1 py-0.5 rounded ${
                        d.category === 'mutation'
                          ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                          : 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300'
                      }`}
                    >
                      {d.afterText}
                    </span>
                  </div>
                  {d.referencedBy && d.referencedBy.length > 0 && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Referenced by:{' '}
                      <span className="font-mono-code text-slate-700 dark:text-slate-200">
                        {d.referencedBy.join(', ')}
                      </span>
                    </span>
                  )}
                  {d.note && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{d.note}</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {/* Active Frame Variables (+ Watch if pinned) */}
      <div className="min-w-[220px] flex-1 space-y-1.5">
        <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          Variables{activeFrame ? ` · ${activeFrame.isGlobal ? 'Global' : activeFrame.name}` : ''}
        </div>
        {frameEntries.length === 0 ? (
          <p className="text-xs text-slate-400 dark:text-slate-500">No variables in scope</p>
        ) : (
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {frameEntries.map(([name, val]) => {
              const isPinned = pinnedVars.includes(name);
              return (
                <div key={name} className="py-0.5 flex items-center gap-1.5 text-xs group">
                  <button
                    type="button"
                    onClick={() => onTogglePin(name)}
                    title={isPinned ? 'Unpin from Watch' : 'Pin to Watch'}
                    className={`p-0.5 rounded transition-opacity ${
                      isPinned
                        ? 'text-sky-600 dark:text-sky-400 opacity-100'
                        : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 hover:text-slate-600 dark:hover:text-slate-300'
                    }`}
                  >
                    {isPinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
                  </button>
                  <span className="font-mono-code text-slate-700 dark:text-slate-300">{name}</span>
                  <span className="text-slate-300 dark:text-slate-600">→</span>
                  {val.kind === 'ref' ? (
                    <button
                      type="button"
                      onClick={() => onSelectObject(val.objectId)}
                      className="font-mono-code text-sky-700 dark:text-sky-400 hover:underline whitespace-nowrap"
                    >
                      {formatRuntimeValue(val, step.objects)}
                    </button>
                  ) : (
                    <span className="font-mono-code font-medium text-slate-900 dark:text-slate-100 truncate max-w-[140px]">
                      {val.repr}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {pinnedVars.length > 0 && activeFrame && (
          <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">Watch:</span>
            {pinnedVars.map((vname) => {
              const v = activeFrame.variables[vname];
              return (
                <span key={vname} className="font-mono-code text-slate-800 dark:text-slate-200">
                  {vname} → {v ? formatRuntimeValue(v, step.objects) : '—'}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Call Stack: single line for Global-only, full list when multiple frames exist */}
      <div className={hasMultipleFrames ? 'min-w-[190px] space-y-1' : 'shrink-0'}>
        {!hasMultipleFrames ? (
          <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <span className="font-semibold text-slate-700 dark:text-slate-200">Call Stack:</span>
            <span className="font-mono-code">
              {step.frames[0]?.isGlobal ? 'Global' : `${step.frames[0]?.name ?? 'Global'}()`}
            </span>
          </div>
        ) : (
          <>
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Call Stack
            </div>
            <div className="space-y-0.5">
              {[...step.frames].reverse().map((frame) => {
                const isSelected = frame.frameId === activeFrame?.frameId;
                const isCurrent = frame.frameId === step.activeFrameId;
                return (
                  <button
                    key={frame.frameId}
                    type="button"
                    onClick={() => onSelectFrame(frame.frameId)}
                    className={`w-full text-left px-2 py-0.5 rounded text-xs flex items-center justify-between transition-colors ${
                      isSelected
                        ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-900 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 border border-transparent'
                    }`}
                  >
                    <span className="font-mono-code font-medium truncate">
                      {isCurrent ? '▶ ' : '  '}
                      {frame.isGlobal ? 'Global' : `${frame.name}()`}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0 ml-2">
                      L{frame.lineno}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
