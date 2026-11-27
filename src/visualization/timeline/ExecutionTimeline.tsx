import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { TraceStep } from '../../trace/models/trace';
import { CanonicalEventCategory, getCanonicalEventLabel } from '../../design/tokens';
import { getEventIcon } from '../../components/execution/EventBadge';
import { ActionTooltip } from '../../components/ui/ActionTooltip';

type TimelineFilter =
  | 'All'
  | 'Assign'
  | 'Cond'
  | 'Loop'
  | 'Func'
  | 'Obj'
  | 'Out'
  | 'Error';

const FILTERS: TimelineFilter[] = [
  'All',
  'Assign',
  'Cond',
  'Loop',
  'Func',
  'Obj',
  'Out',
  'Error',
];

function matchesFilter(cat: CanonicalEventCategory, filter: TimelineFilter): boolean {
  if (filter === 'All') return true;
  if (filter === 'Assign') return cat === 'Assignment' || cat === 'Reference Assignment' || cat === 'Expression';
  if (filter === 'Cond') return cat === 'Condition';
  if (filter === 'Loop') return cat === 'Loop Iteration';
  if (filter === 'Func') return cat === 'Function Call' || cat === 'Function Return';
  if (filter === 'Obj') return cat === 'Collection Mutation' || cat === 'Reference Assignment';
  if (filter === 'Out') return cat === 'Output';
  if (filter === 'Error') return cat === 'Exception';
  return true;
}

function getTimelineItemTone(cat: CanonicalEventCategory): string {
  switch (cat) {
    case 'Collection Mutation':
      return 'bg-amber-50/70 dark:bg-amber-950/35 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800/70 hover:border-amber-300 dark:hover:border-amber-700';
    case 'Reference Assignment':
    case 'Function Call':
    case 'Function Return':
      return 'bg-indigo-50/60 dark:bg-indigo-950/35 text-indigo-900 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/70 hover:border-indigo-300 dark:hover:border-indigo-700';
    case 'Output':
      return 'bg-emerald-50/70 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70 hover:border-emerald-300 dark:hover:border-emerald-700';
    case 'Condition':
      return 'bg-slate-50 dark:bg-[#131A26] text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-600';
    case 'Exception':
      return 'bg-rose-50 dark:bg-rose-950/45 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/70 hover:bg-rose-100 dark:hover:bg-rose-950/65';
    default:
      return 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700';
  }
}

function getStepTimelineLabel(step: TraceStep): string {
  if (step.eventType === 'VariableCreated') {
    const createdObjDiff = step.diffs.find(
      (d) => d.kind === 'ObjectCreated' && d.objectId
    );
    const createdObj = createdObjDiff?.objectId
      ? step.objects[createdObjDiff.objectId]
      : undefined;
    if (createdObj) {
      if (createdObj.kind === 'list') return 'Create List';
      if (createdObj.kind === 'dict') return 'Create Dict';
      if (createdObj.kind === 'set') return 'Create Set';
      if (createdObj.kind === 'tuple') return 'Create Tuple';
    }
  }
  if (step.eventType === 'CollectionElementAdded') return 'Add Element';
  if (step.eventType === 'CollectionElementRemoved') return 'Remove Element';
  if (step.eventType === 'CollectionElementUpdated') return 'Update Element';
  if (step.eventType === 'ExpressionEvaluated') {
    const trimmed = step.sourceLine.trim();
    if (trimmed === 'break') return 'Break';
    if (trimmed === 'continue') return 'Continue';
  }
  return getCanonicalEventLabel(step.eventType);
}

const TIMELINE_WINDOW_THRESHOLD = 150;
const TIMELINE_WINDOW_SIZE = 120;

interface ExecutionTimelineProps {
  steps: TraceStep[];
  currentStepIndex: number;
  onSelectStep: (index: number) => void;
}

export const ExecutionTimeline: React.FC<ExecutionTimelineProps> = ({
  steps,
  currentStepIndex,
  onSelectStep,
}) => {
  const [filter, setFilter] = useState<TimelineFilter>('All');
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setFilter('All');
  }, [steps]);

  useEffect(() => {
    const container = scrollerRef.current;
    const el = activeRef.current;
    if (!container || !el) return;
    const targetLeft = el.offsetLeft - container.clientWidth / 2 + el.clientWidth / 2;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: 'smooth',
    });
  }, [currentStepIndex, filter]);

  const visibleSteps = useMemo(() => {
    return steps
      .map((s, idx) => ({
        step: s,
        idx,
        category: getCanonicalEventLabel(s.eventType),
        displayLabel: getStepTimelineLabel(s),
      }))
      .filter((item) => matchesFilter(item.category, filter));
  }, [steps, filter]);

  const windowedResult = useMemo(() => {
    if (visibleSteps.length <= TIMELINE_WINDOW_THRESHOLD) {
      return {
        items: visibleSteps,
        isWindowed: false,
        startPos: 1,
        endPos: visibleSteps.length,
        total: visibleSteps.length,
      };
    }

    let anchor = visibleSteps.findIndex((item) => item.idx >= currentStepIndex);
    if (anchor === -1) anchor = visibleSteps.length - 1;

    const half = Math.floor(TIMELINE_WINDOW_SIZE / 2);
    let start = Math.max(0, anchor - half);
    const end = Math.min(visibleSteps.length, start + TIMELINE_WINDOW_SIZE);
    start = Math.max(0, end - TIMELINE_WINDOW_SIZE);

    return {
      items: visibleSteps.slice(start, end),
      isWindowed: true,
      startPos: start + 1,
      endPos: end,
      total: visibleSteps.length,
    };
  }, [visibleSteps, currentStepIndex]);

  if (steps.length === 0) {
    return (
      <div className="h-10 shrink-0 w-full min-w-0 px-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0F141F] flex items-center text-xs text-slate-400 dark:text-slate-500">
        Execution timeline will appear after running code.
      </div>
    );
  }

  return (
    <section
      aria-label="Execution Timeline"
      className="shrink-0 w-full min-w-0 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0F141F] flex flex-col overflow-hidden"
    >
      {/* Top Row: Label, Jump Start/End, and Readable Category Filters */}
      <div className="min-h-8 shrink-0 px-3 py-1 border-b border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Execution Timeline
          </span>
          <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
          <div className="flex items-center gap-0.5 shrink-0">
            <ActionTooltip label="Jump to beginning" side="top">
              <button
                type="button"
                disabled={currentStepIndex === 0}
                onClick={() => onSelectStep(0)}
                aria-label="Jump to first step"
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white dark:hover:bg-[#1A2233] rounded disabled:opacity-35 transition-colors"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
            </ActionTooltip>
            <ActionTooltip label="Jump to end" side="top">
              <button
                type="button"
                disabled={currentStepIndex >= steps.length - 1}
                onClick={() => onSelectStep(steps.length - 1)}
                aria-label="Jump to last step"
                className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-white dark:hover:bg-[#1A2233] rounded disabled:opacity-35 transition-colors"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            </ActionTooltip>
          </div>

          {windowedResult.isWindowed && (
            <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap pl-1 border-l border-slate-200 dark:border-slate-800">
              Showing {windowedResult.startPos}–{windowedResult.endPos} of {windowedResult.total}
            </span>
          )}
        </div>

        {/* Horizontally scrollable category filter bar so filters stay readable at any width */}
        <div
          role="group"
          aria-label="Timeline event filters"
          className="flex items-center gap-1 min-w-0 overflow-x-auto py-0.5"
        >
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-2 py-0.5 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                filter === f
                  ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-[#1A2233]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom Row: Dedicated Full-Width Horizontally Scrollable Timeline Track */}
      <div
        ref={scrollerRef}
        className="w-full min-w-0 overflow-x-auto px-3 py-1.5 flex items-center gap-1.5 bg-white/50 dark:bg-[#0B0F18]"
      >
        {windowedResult.items.length === 0 ? (
          <span className="text-xs text-slate-400 dark:text-slate-500 px-1 py-0.5 whitespace-nowrap">
            No {filter.toLowerCase()} steps in this trace
          </span>
        ) : (
          windowedResult.items.map(({ step: s, idx, category, displayLabel }) => {
            const isCurrent = idx === currentStepIndex;
            const isError =
              s.eventType === 'ExceptionThrown' ||
              s.eventType === 'RuntimeError' ||
              s.eventType === 'Timeout';

            return (
              <button
                key={s.step}
                ref={isCurrent ? activeRef : undefined}
                type="button"
                onClick={() => onSelectStep(idx)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs whitespace-nowrap shrink-0 border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                  isCurrent
                    ? isError
                      ? 'bg-rose-600 border-rose-600 text-white font-semibold ring-2 ring-rose-500/25 shadow-xs'
                      : 'bg-sky-600 border-sky-600 text-white font-semibold ring-2 ring-sky-500/25 shadow-xs'
                    : getTimelineItemTone(category)
                }`}
              >
                {getEventIcon(s.eventType, 'w-3 h-3 shrink-0')}
                <span className="tabular-nums">Step {s.step}</span>
                <span className="opacity-60">·</span>
                <span>{displayLabel}</span>
              </button>
            );
          })
        )}
      </div>
    </section>
  );
};
