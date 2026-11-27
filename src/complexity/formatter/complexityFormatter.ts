import { ComplexityConfidence } from '../models/complexity';

export function formatConfidenceLabel(confidence: ComplexityConfidence): string {
  switch (confidence) {
    case 'high':
      return 'Static AST analysis';
    case 'medium':
      return 'Analysis confidence: Medium';
    case 'needs_review':
      return 'Unable to determine complexity reliably.';
  }
}

export function getConfidenceToneClass(confidence: ComplexityConfidence): string {
  switch (confidence) {
    case 'high':
      return 'text-slate-600 dark:text-slate-400';
    case 'medium':
      return 'text-amber-700 dark:text-amber-400';
    case 'needs_review':
      return 'text-rose-700 dark:text-rose-400';
  }
}
