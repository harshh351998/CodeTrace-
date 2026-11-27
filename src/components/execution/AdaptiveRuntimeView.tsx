import React, { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, ArrowRight, Box, Eye, Network, Pin, X } from 'lucide-react';
import { HeapObject, RuntimeValue, StackFrame, TraceStep } from '../../trace/models/trace';
import { ObjectGraph } from '../../visualization/objectGraph/ObjectGraph';
import {
  buildReadableDiffs,
  formatRuntimeValue,
  getReferencingVariables,
} from '../../trace/diff/stateDiff';
import { getCanonicalEventLabel } from '../../design/tokens';
import type { ThemeMode } from '../../App';

export type RuntimeViewMode = 'variables' | 'objects' | 'graph' | 'stack' | 'changes';

interface AdaptiveRuntimeViewProps {
  executionId: string | null;
  step: TraceStep | null;
  stepsUpToCurrent: TraceStep[];
  viewMode: RuntimeViewMode;
  onChangeViewMode?: (mode: RuntimeViewMode) => void;
  theme?: ThemeMode;
  selectedObjectId: string | null;
  selectedFrameId: string | null;
  showVariables: boolean;
  showCallStack: boolean;
  showObjectLabels: boolean;
  pinnedVars: string[];
  fitTrigger: number;
  resetGraphTrigger: number;
  focusObjectTrigger?: { objectId: string; seq: number } | null;
  onSelectObject: (objectId: string | null) => void;
  onSelectFrame: (frameId: string) => void;
  onTogglePin: (varName: string) => void;
  onHoverVariable?: (varName: string | null) => void;
  onHoverObject?: (objectId: string | null) => void;
  onJumpToStep?: (stepIndex: number) => void;
}

function findVariableValue(
  varName: string,
  frames: StackFrame[],
  activeFrameId: string
): RuntimeValue | null {
  const activeFrame = frames.find((f) => f.frameId === activeFrameId);
  if (activeFrame && varName in activeFrame.variables) {
    return activeFrame.variables[varName];
  }
  for (let i = frames.length - 1; i >= 0; i--) {
    if (varName in frames[i].variables) {
      return frames[i].variables[varName];
    }
  }
  return null;
}

function getVisibleHeapObjects(step: TraceStep | null): HeapObject[] {
  if (!step) return [];
  return Object.values(step.objects).filter((obj) => {
    if (obj.kind !== 'function') return true;
    const fnName = obj.label.replace(/^Function \((.+)\)$/, '$1');
    let refs = 0;
    let nonMatching = false;
    for (const frame of step.frames) {
      for (const [vn, v] of Object.entries(frame.variables)) {
        if (v.kind === 'ref' && v.objectId === obj.id) {
          refs++;
          if (vn !== fnName) nonMatching = true;
        }
      }
    }
    return nonMatching || refs > 1;
  });
}

export const AdaptiveRuntimeView: React.FC<AdaptiveRuntimeViewProps> = ({
  executionId,
  step,
  stepsUpToCurrent,
  viewMode,
  onChangeViewMode,
  theme = 'light',
  selectedObjectId,
  selectedFrameId,
  showVariables,
  showCallStack,
  showObjectLabels,
  pinnedVars,
  fitTrigger,
  resetGraphTrigger,
  focusObjectTrigger = null,
  onSelectObject,
  onSelectFrame,
  onTogglePin,
  onHoverVariable,
  onHoverObject,
  onJumpToStep,
}) => {
  const visibleHeapObjects = useMemo(() => getVisibleHeapObjects(step), [step]);

  const activeHeapObjects = useMemo(
    () => visibleHeapObjects.filter((o) => !o.unreferenced),
    [visibleHeapObjects]
  );

  const objectCountLabel = useMemo(() => {
    if (!step) return 'Ready';
    const objCount = activeHeapObjects.length;
    if (objCount > 0) {
      return `${objCount} ${objCount === 1 ? 'object' : 'objects'}`;
    }
    const frameCount = step.frames.length;
    if (frameCount > 1) {
      return `${frameCount} frames`;
    }
    const varCount = Object.keys(step.frames[0]?.variables ?? {}).length;
    return `${varCount} ${varCount === 1 ? 'variable' : 'variables'}`;
  }, [step, activeHeapObjects.length]);

  const runtimeHeader = (
    <div className="h-9 shrink-0 px-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F141F] flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
          Runtime
        </span>
        <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums truncate">
          · {objectCountLabel}
        </span>
      </div>

      <div
        role="tablist"
        aria-label="Runtime visualization mode"
        className="inline-flex items-center bg-slate-100 dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5 shrink-0"
      >
        {(
          [
            { id: 'variables', label: 'Variables' },
            { id: 'objects', label: 'Objects' },
            { id: 'graph', label: 'Graph' },
          ] as Array<{ id: RuntimeViewMode; label: string }>
        ).map((tab) => {
          const isActive = viewMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChangeViewMode?.(tab.id)}
              className={`px-2.5 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap border ${
                isActive
                  ? 'bg-white dark:bg-[#1E293B] text-sky-700 dark:text-sky-300 font-semibold border-slate-200/90 dark:border-slate-600/80 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 font-medium border-transparent hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
              {tab.id === 'objects' && activeHeapObjects.length > 0 && (
                <span
                  className={`ml-1 text-[10px] tabular-nums ${
                    isActive ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {activeHeapObjects.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );

  const watchBar =
    step && pinnedVars.length > 0 ? (
      <div className="shrink-0 bg-white dark:bg-[#0F141F] border-b border-slate-200 dark:border-slate-800 px-3 py-1.5 flex items-center gap-2 overflow-x-auto">
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
          <Pin className="w-3 h-3" />
          <span>Watch</span>
        </span>
        <div className="flex items-center gap-1.5">
          {pinnedVars.map((varName) => {
            const val = findVariableValue(varName, step.frames, step.activeFrameId);
            const displayVal = val ? formatRuntimeValue(val, step.objects) : 'out of scope';
            const refObjId = val?.kind === 'ref' ? val.objectId : null;
            return (
              <div
                key={varName}
                onMouseEnter={() => onHoverVariable?.(varName)}
                onMouseLeave={() => onHoverVariable?.(null)}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#131A26] text-xs shrink-0"
              >
                <span className="font-mono-code font-medium text-slate-700 dark:text-slate-200">
                  {varName}
                </span>
                <span className="text-slate-300 dark:text-slate-600">=</span>
                {refObjId ? (
                  <button
                    type="button"
                    onClick={() => onSelectObject(refObjId)}
                    className="font-mono-code text-sky-700 dark:text-sky-400 hover:underline"
                  >
                    {displayVal}
                  </button>
                ) : (
                  <span
                    className={`font-mono-code ${
                      val
                        ? 'text-slate-900 dark:text-slate-100 font-medium'
                        : 'text-slate-400 dark:text-slate-500 italic'
                    }`}
                  >
                    {displayVal}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onTogglePin(varName)}
                  aria-label={`Unpin ${varName}`}
                  className="text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    ) : null;

  if (!step) {
    return (
      <div className="h-full w-full min-h-0 min-w-0 flex flex-col bg-[#F8FAFC] dark:bg-[#090D16] overflow-hidden">
        {runtimeHeader}
        <div className="flex-1 min-h-0 flex items-center justify-center text-center px-6">
          <div className="max-w-sm space-y-1">
            <div className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Runtime Visualization
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Run your code to inspect variables, objects, and references.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const changedVars = new Map<string, { before: string; after: string }>();
  for (const d of step.diffs) {
    if (d.variable && d.frameId && d.after) {
      changedVars.set(`${d.frameId}:${d.variable}`, {
        before: d.before ? formatRuntimeValue(d.before, step.objects) : 'unset',
        after: formatRuntimeValue(d.after, step.objects),
      });
    }
  }

  // 1. Graph mode (strictly contained inside Runtime pane)
  if (viewMode === 'graph') {
    return (
      <div className="h-full min-h-0 w-full flex flex-col bg-[#F8FAFC] dark:bg-[#090D16] overflow-hidden">
        {runtimeHeader}
        {watchBar}
        <div className="relative flex-1 min-h-0 overflow-hidden">
          {showCallStack && step.frames.length > 1 && (
            <div className="absolute top-3 left-3 z-10 max-w-[300px] bg-white/95 dark:bg-[#131A26]/95 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-medium text-slate-500 dark:text-slate-400">Call Stack:</span>
              {step.frames.map((f, idx) => (
                <React.Fragment key={f.frameId}>
                  {idx > 0 && <span className="text-slate-300 dark:text-slate-600">›</span>}
                  <button
                    type="button"
                    onClick={() => onSelectFrame(f.frameId)}
                    className={`font-mono-code whitespace-nowrap ${
                      f.frameId === step.activeFrameId
                        ? 'font-semibold text-indigo-700 dark:text-indigo-400'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {f.isGlobal ? 'Global' : `${f.name}()`}
                  </button>
                </React.Fragment>
              ))}
            </div>
          )}

          <ObjectGraph
            executionId={executionId}
            step={step}
            theme={theme}
            selectedObjectId={selectedObjectId}
            selectedFrameId={selectedFrameId}
            showVariables={showVariables}
            showObjectLabels={showObjectLabels}
            pinnedVars={pinnedVars}
            fitTrigger={fitTrigger}
            resetGraphTrigger={resetGraphTrigger}
            focusObjectTrigger={focusObjectTrigger}
            onSelectObject={onSelectObject}
            onSelectFrame={onSelectFrame}
            onTogglePin={onTogglePin}
            onHoverVariable={onHoverVariable}
            onHoverObject={onHoverObject}
          />
        </div>
      </div>
    );
  }

  // 2. Objects mode: inspectable heap objects list
  if (viewMode === 'objects') {
    const mutatedIds = new Set(
      step.diffs
        .filter(
          (d) =>
            d.kind === 'CollectionElementAdded' ||
            d.kind === 'CollectionElementUpdated' ||
            d.kind === 'CollectionElementRemoved' ||
            d.kind === 'ObjectMutated'
        )
        .map((d) => d.objectId)
        .filter(Boolean) as string[]
    );

    return (
      <div className="h-full w-full min-h-0 min-w-0 flex flex-col bg-[#F8FAFC] dark:bg-[#090D16] overflow-hidden">
        {runtimeHeader}
        {watchBar}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5">
          {visibleHeapObjects.length === 0 ? (
            <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center px-4">
              <Box className="w-5 h-5 text-slate-300 dark:text-slate-600 mb-1.5" />
              <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
                No heap objects at this step
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                Lists, dictionaries, sets, tuples, and class instances appear here when created.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
              {visibleHeapObjects.map((obj) => {
                const refs = getReferencingVariables(obj.id, step.frames, step.objects);
                const isSelected = selectedObjectId === obj.id;
                const isMutated = mutatedIds.has(obj.id);
                return (
                  <div
                    key={obj.id}
                    onMouseEnter={() => onHoverObject?.(obj.id)}
                    onMouseLeave={() => onHoverObject?.(null)}
                    onClick={() => onSelectObject(obj.id)}
                    className={`rounded-lg bg-white dark:bg-[#111827] border p-3 cursor-pointer transition-colors space-y-2 ${
                      isSelected
                        ? 'border-sky-500 ring-1 ring-sky-200 dark:ring-sky-500/30'
                        : isMutated
                        ? 'border-amber-400 dark:border-amber-600'
                        : obj.unreferenced
                        ? 'border-dashed border-slate-300 dark:border-slate-700 opacity-70'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono-code text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {showObjectLabels ? obj.label : obj.typeName}
                        </span>
                        <span className="text-[11px] font-mono-code text-slate-400 dark:text-slate-500 shrink-0">
                          {obj.typeName}
                          {obj.length !== null ? ` (${obj.length})` : ''}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectObject(obj.id);
                          }}
                          title="Inspect object details"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2233] rounded"
                        >
                          <Eye className="w-3 h-3" />
                          <span>Inspect</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectObject(obj.id);
                            onChangeViewMode?.('graph');
                          }}
                          title="Show in reference graph"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 rounded"
                        >
                          <Network className="w-3 h-3" />
                          <span>Graph</span>
                        </button>
                      </div>
                    </div>

                    <div className="font-mono-code text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-[#0D1117] border border-slate-100 dark:border-slate-800 rounded px-2.5 py-1.5 overflow-x-auto whitespace-nowrap">
                      {obj.preview || obj.typeName}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="truncate">
                        {refs.length > 0 ? (
                          <>
                            Referenced by:{' '}
                            <span className="font-mono-code font-medium text-slate-700 dark:text-slate-200">
                              {refs.join(', ')}
                            </span>
                          </>
                        ) : (
                          'Unreferenced'
                        )}
                      </span>
                      {obj.lastChangedStep !== undefined && (
                        <span className="tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                          Updated Step {obj.lastChangedStep}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 3. Dedicated Changes History mode (available via View menu)
  if (viewMode === 'changes') {
    const historyEntries = stepsUpToCurrent
      .map((s, idx) => ({
        step: s,
        idx,
        items: buildReadableDiffs(s),
      }))
      .filter((entry) => entry.items.length > 0)
      .reverse();

    return (
      <div className="h-full w-full min-h-0 min-w-0 flex flex-col bg-[#F8FAFC] dark:bg-[#090D16] overflow-hidden">
        {runtimeHeader}
        {watchBar}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2.5">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            State Changes · Steps 1–{step.step}
          </div>
          {historyEntries.length === 0 ? (
            <div className="text-xs text-slate-400 dark:text-slate-500">
              No state mutations or bindings recorded yet.
            </div>
          ) : (
            <div className="max-w-2xl space-y-2">
              {historyEntries.map(({ step: s, idx, items }) => (
                <div
                  key={s.step}
                  onClick={() => onJumpToStep?.(idx)}
                  className={`rounded-lg bg-white dark:bg-[#111827] border p-2.5 cursor-pointer transition-colors ${
                    s.step === step.step
                      ? 'border-sky-400 dark:border-sky-500 ring-1 ring-sky-100 dark:ring-sky-500/25'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                    <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      Step {s.step} · {getCanonicalEventLabel(s.eventType)}
                    </span>
                    <code className="font-mono-code text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                      L{s.lineno}: {s.sourceLine}
                    </code>
                  </div>
                  <div className="space-y-1">
                    {items.map((item) => (
                      <div key={item.id} className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-mono-code font-medium text-slate-800 dark:text-slate-200">
                          {item.title}:
                        </span>
                        {item.beforeText && (
                          <>
                            <span className="font-mono-code text-slate-400 dark:text-slate-500">
                              {item.beforeText}
                            </span>
                            <ArrowRight className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                          </>
                        )}
                        <span className="font-mono-code font-semibold text-slate-900 dark:text-slate-100">
                          {item.afterText}
                        </span>
                        {item.note && (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            ({item.note})
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 4. Variables & Call Stack view (default primary runtime inspection view)
  const framesTopDown = [...step.frames].reverse();
  const isStackView =
    viewMode === 'stack' || step.frames.length > 1 || step.eventType === 'FunctionReturned';
  const returningFrameName =
    step.eventType === 'FunctionReturned' ? step.detail.functionName : null;
  const returnValueText =
    step.eventType === 'FunctionReturned' && step.detail.returnValue
      ? formatRuntimeValue(step.detail.returnValue, step.objects)
      : null;

  return (
    <div className="h-full w-full min-h-0 min-w-0 flex flex-col bg-[#F8FAFC] dark:bg-[#090D16] overflow-hidden">
      {runtimeHeader}
      {watchBar}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
        <div className="max-w-xl space-y-2">
          {returningFrameName && returnValueText && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16 }}
              className="mb-1 px-3 py-1.5 rounded-md border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/80 dark:bg-indigo-950/40 flex items-center justify-between text-xs"
            >
              <span className="font-mono-code font-medium text-indigo-900 dark:text-indigo-200">
                {returningFrameName}() unwinding
              </span>
              <span className="font-mono-code font-semibold text-indigo-800 dark:text-indigo-300 flex items-center gap-1">
                <ArrowRight className="w-3 h-3" />
                {returnValueText}
              </span>
            </motion.div>
          )}

          {isStackView && (
            <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
              Call Stack · {step.frames.length} {step.frames.length === 1 ? 'frame' : 'frames'}
            </div>
          )}

          <AnimatePresence initial={false}>
            {(showCallStack ? framesTopDown : framesTopDown.slice(0, 1)).map((frame, idx) => {
              const isCurrent = frame.frameId === step.activeFrameId;
              const isSelected = frame.frameId === (selectedFrameId ?? step.activeFrameId);
              const entries = Object.entries(frame.variables);

              const frameTitle =
                !frame.isGlobal && entries.length > 0
                  ? `${frame.name}(${entries
                      .slice(0, 2)
                      .map(([, v]) => formatRuntimeValue(v, step.objects))
                      .join(', ')})`
                  : frame.isGlobal
                  ? 'Global'
                  : `${frame.name}()`;

              return (
                <React.Fragment key={frame.frameId}>
                  {idx > 0 && showCallStack && (
                    <div className="flex justify-center py-0.5 text-slate-400 dark:text-slate-500">
                      <ArrowDown className="w-3.5 h-3.5" />
                    </div>
                  )}
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    onClick={() => onSelectFrame(frame.frameId)}
                    className={`rounded-lg bg-white dark:bg-[#111827] border transition-colors cursor-pointer ${
                      isCurrent
                        ? 'border-sky-500 shadow-xs'
                        : isSelected
                        ? 'border-slate-400 dark:border-slate-500'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div
                      className={`px-3 py-1.5 border-b flex items-center justify-between text-xs rounded-t-lg ${
                        isCurrent
                          ? 'bg-sky-50/80 dark:bg-sky-950/50 border-sky-100 dark:border-sky-900/70 text-sky-900 dark:text-sky-200'
                          : 'bg-slate-50 dark:bg-[#131A26] border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span className="font-mono-code font-semibold">{frameTitle}</span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        line {frame.lineno}
                      </span>
                    </div>

                    {showVariables && (
                      <div className="px-3 py-1.5">
                        {entries.length === 0 ? (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            No variables in scope
                          </span>
                        ) : (
                          <div className="divide-y divide-slate-100 dark:divide-slate-800">
                            {entries.map(([varName, val]) => {
                              const change = changedVars.get(`${frame.frameId}:${varName}`);
                              const isPinned = pinnedVars.includes(varName);
                              const refObjId = val.kind === 'ref' ? val.objectId : null;
                              const refObj = refObjId ? step.objects[refObjId] : null;
                              const refPreview = refObj?.preview ? ` · ${refObj.preview}` : '';

                              return (
                                <div
                                  key={varName}
                                  onMouseEnter={() => {
                                    onHoverVariable?.(varName);
                                    if (refObjId) onHoverObject?.(refObjId);
                                  }}
                                  onMouseLeave={() => {
                                    onHoverVariable?.(null);
                                    if (refObjId) onHoverObject?.(null);
                                  }}
                                  className={`group py-1.5 px-1.5 -mx-1.5 rounded flex items-center justify-between gap-3 text-xs ${
                                    change
                                      ? 'bg-amber-50/80 dark:bg-amber-950/40'
                                      : 'hover:bg-slate-50 dark:hover:bg-[#1A2233]'
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onTogglePin(varName);
                                      }}
                                      title={isPinned ? 'Unpin from Watch' : 'Pin to Watch'}
                                      className={`p-0.5 rounded transition-opacity ${
                                        isPinned
                                          ? 'text-sky-600 dark:text-sky-400 opacity-100'
                                          : 'text-slate-300 dark:text-slate-600 opacity-0 group-hover:opacity-100 hover:text-sky-600 dark:hover:text-sky-400'
                                      }`}
                                    >
                                      <Pin className="w-2.5 h-2.5" />
                                    </button>
                                    <span className="font-mono-code font-medium text-slate-800 dark:text-slate-200 truncate">
                                      {varName}
                                    </span>
                                  </div>

                                  {change ? (
                                    <span className="font-mono-code flex items-center gap-1.5 text-slate-900 dark:text-slate-100 shrink-0">
                                      {change.before !== 'unset' && (
                                        <>
                                          <span className="text-slate-400 dark:text-slate-500">
                                            {change.before}
                                          </span>
                                          <ArrowRight className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                        </>
                                      )}
                                      {refObjId ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onSelectObject(refObjId);
                                          }}
                                          className="font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                                        >
                                          {change.after}
                                        </button>
                                      ) : (
                                        <span className="font-semibold text-amber-900 dark:text-amber-300">
                                          {change.after}
                                        </span>
                                      )}
                                    </span>
                                  ) : refObjId ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onSelectObject(refObjId);
                                      }}
                                      className="font-mono-code text-sky-700 dark:text-sky-400 hover:underline truncate max-w-[65%] text-right"
                                    >
                                      → {formatRuntimeValue(val, step.objects)}
                                      {refPreview && (
                                        <span className="text-slate-400 dark:text-slate-500 font-normal">
                                          {refPreview}
                                        </span>
                                      )}
                                    </button>
                                  ) : (
                                    <span className="font-mono-code text-slate-900 dark:text-slate-100 font-medium truncate max-w-[65%] text-right">
                                      {formatRuntimeValue(val, step.objects)}
                                    </span>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </motion.div>
                </React.Fragment>
              );
            })}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
