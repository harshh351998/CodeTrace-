import React from 'react';
import {
  AlertCircle,
  ArrowRightLeft,
  Code2,
  CornerDownLeft,
  Equal,
  FunctionSquare,
  GitBranch,
  Layers,
  Repeat,
  Terminal,
} from 'lucide-react';
import { TraceEventType } from '../../trace/models/trace';
import { CanonicalEventCategory, getCanonicalEventLabel } from '../../design/tokens';

export function getEventIcon(eventType: TraceEventType, className = 'w-3.5 h-3.5 shrink-0') {
  const category: CanonicalEventCategory = getCanonicalEventLabel(eventType);
  switch (category) {
    case 'Assignment':
      return <Equal className={className} />;
    case 'Reference Assignment':
      return <ArrowRightLeft className={className} />;
    case 'Condition':
      return <GitBranch className={className} />;
    case 'Loop Iteration':
      return <Repeat className={className} />;
    case 'Function Call':
      return <FunctionSquare className={className} />;
    case 'Function Return':
      return <CornerDownLeft className={className} />;
    case 'Collection Mutation':
      return <Layers className={className} />;
    case 'Output':
      return <Terminal className={className} />;
    case 'Exception':
      return <AlertCircle className={className} />;
    case 'Expression':
    default:
      return <Code2 className={className} />;
  }
}

export function getEventAccentClass(eventType: TraceEventType): string {
  const category = getCanonicalEventLabel(eventType);
  switch (category) {
    case 'Condition':
      return 'text-sky-700 dark:text-sky-400';
    case 'Collection Mutation':
      return 'text-amber-700 dark:text-amber-400';
    case 'Function Call':
    case 'Function Return':
    case 'Reference Assignment':
      return 'text-indigo-700 dark:text-indigo-400';
    case 'Output':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'Exception':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-slate-600 dark:text-slate-300';
  }
}
