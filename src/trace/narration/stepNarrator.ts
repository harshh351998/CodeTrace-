import { ComplexityAnalysis } from '../../complexity/models/complexity';
import { TraceStep } from '../models/trace';
import { generateExplanation, NarrationRuntimeContext } from './tutorExplainer';

export { generateExplanation };
export type { NarrationRuntimeContext };

export interface StepNarrationInput {
  step: TraceStep;
  prevStep?: TraceStep | null;
  nextStep?: TraceStep | null;
  stepIndex?: number;
  totalSteps?: number;
  allSteps?: TraceStep[];
}

export interface SpokenCodeLine {
  lineNumber: number;
  text: string;
  indentLevel: number;
}

function speakBigO(bigO: string): string {
  return bigO.replace(/^O\((.+)\)$/, (_, inner: string) => {
    const spoken = inner
      .replace(/²/g, ' squared')
      .replace(/³/g, ' cubed')
      .replace(/ⁿ/g, ' to the n')
      .replace(/\^2/g, ' squared')
      .replace(/\^3/g, ' cubed')
      .replace(/\*/g, ' times ');
    return `O of ${spoken}`;
  });
}

export function buildStepNarration({
  step,
  prevStep = null,
  nextStep = null,
  stepIndex,
  totalSteps,
  allSteps,
}: StepNarrationInput): string {
  return generateExplanation(step, {
    stepIndex,
    totalSteps,
    prevStep,
    nextStep,
    allSteps,
  });
}

export function buildComplexityNarration(
  analysis: ComplexityAnalysis | null,
  isStale: boolean
): string {
  if (isStale) {
    return 'The code has changed since the last complexity analysis. Run re-analyze to hear an updated explanation.';
  }
  if (!analysis) {
    return 'Complexity analysis has not been run yet.';
  }
  if (!analysis.determined) {
    return `I can't determine a single reliable Big-O bound here. ${analysis.confidenceReason}`.trim();
  }

  const parts: string[] = [];

  if (analysis.time.casesDiffer && analysis.time.bestCase) {
    parts.push(
      `This program runs in ${speakBigO(
        analysis.time.worstCase
      )} time in the worst case, and ${speakBigO(
        analysis.time.bestCase
      )} in the best case.`
    );
  } else {
    parts.push(`This program has ${speakBigO(analysis.time.worstCase)} time complexity.`);
  }

  if (analysis.time.explanation) {
    parts.push(analysis.time.explanation);
  }

  parts.push(`For memory, auxiliary space is ${speakBigO(analysis.space.auxiliary)}.`);
  if (analysis.space.callStack && analysis.space.callStack !== 'O(1)') {
    parts.push(`Call stack depth takes ${speakBigO(analysis.space.callStack)} space.`);
  }
  if (analysis.space.explanation) {
    parts.push(analysis.space.explanation);
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function speakOperators(expr: string): string {
  return expr
    .replace(/\*\*/g, ' to the power of ')
    .replace(/\/\//g, ' integer divided by ')
    .replace(/==/g, ' equals ')
    .replace(/!=/g, ' does not equal ')
    .replace(/>=/g, ' is greater than or equal to ')
    .replace(/<=/g, ' is less than or equal to ')
    .replace(/>/g, ' is greater than ')
    .replace(/</g, ' is less than ')
    .replace(/\+/g, ' plus ')
    .replace(/-/g, ' minus ')
    .replace(/\*/g, ' times ')
    .replace(/\//g, ' divided by ')
    .replace(/%/g, ' modulo ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatPythonLineForSpeech(trimmed: string): string {
  if (trimmed.startsWith('#')) {
    return `Comment: ${trimmed.slice(1).trim()}.`;
  }

  const defMatch = trimmed.match(/^def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*:/);
  if (defMatch) {
    const params = defMatch[2].trim();
    return params
      ? `Define function ${defMatch[1]} with parameters ${params}.`
      : `Define function ${defMatch[1]} with no parameters.`;
  }

  const classMatch = trimmed.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]*)\))?\s*:/);
  if (classMatch) {
    return `Define class ${classMatch[1]}.`;
  }

  const forMatch = trimmed.match(/^for\s+(.+?)\s+in\s+(.+)\s*:/);
  if (forMatch) {
    return `For each ${forMatch[1]} in ${speakOperators(forMatch[2])}.`;
  }

  const whileMatch = trimmed.match(/^while\s+(.+)\s*:/);
  if (whileMatch) {
    return `While ${speakOperators(whileMatch[1])}.`;
  }

  const elifMatch = trimmed.match(/^elif\s+(.+)\s*:/);
  if (elifMatch) {
    return `Otherwise, if ${speakOperators(elifMatch[1])}.`;
  }

  const ifMatch = trimmed.match(/^if\s+(.+)\s*:/);
  if (ifMatch) {
    return `If ${speakOperators(ifMatch[1])}.`;
  }

  if (/^else\s*:/.test(trimmed)) {
    return 'Otherwise.';
  }

  const retMatch = trimmed.match(/^return(?:\s+(.+))?$/);
  if (retMatch) {
    return retMatch[1] ? `Return ${speakOperators(retMatch[1])}.` : 'Return.';
  }

  const printMatch = trimmed.match(/^print\((.+)\)$/);
  if (printMatch) {
    return `Print ${printMatch[1]}.`;
  }

  const assignMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_.[\]]*)\s*=\s*([^=].*)$/);
  if (assignMatch) {
    return `Set ${assignMatch[1]} to ${speakOperators(assignMatch[2])}.`;
  }

  const augAssignMatch = trimmed.match(/^([A-Za-z_][A-Za-z0-9_.[\]]*)\s*(\+=|-=|\*=|\/=)\s*(.+)$/);
  if (augAssignMatch) {
    const verb =
      augAssignMatch[2] === '+='
        ? 'increases by'
        : augAssignMatch[2] === '-='
        ? 'decreases by'
        : augAssignMatch[2] === '*='
        ? 'multiplies by'
        : 'divides by';
    return `${augAssignMatch[1]} ${verb} ${speakOperators(augAssignMatch[3])}.`;
  }

  return `${speakOperators(trimmed)}.`;
}

export function buildCodeNarrationLines(
  source: string,
  options: { includeComments?: boolean } = {}
): SpokenCodeLine[] {
  const { includeComments = false } = options;
  const rawLines = source.split(/\r?\n/);
  const result: SpokenCodeLine[] = [];
  let prevIndent = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const raw = rawLines[i];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#') && !includeComments) continue;

    let effective = trimmed;
    if (!includeComments && !trimmed.startsWith('#')) {
      let inQuote: string | null = null;
      for (let c = 0; c < trimmed.length; c++) {
        const ch = trimmed[c];
        if (inQuote) {
          if (ch === inQuote && trimmed[c - 1] !== '\\') inQuote = null;
        } else if (ch === '"' || ch === "'") {
          inQuote = ch;
        } else if (ch === '#') {
          effective = trimmed.slice(0, c).trimEnd();
          break;
        }
      }
    }

    if (!effective) continue;

    const leadingSpaces = raw.length - raw.trimStart().length;
    const indentLevel = Math.floor(leadingSpaces / 4);
    const indentPrefix = indentLevel > prevIndent ? 'Inside this block, ' : '';
    prevIndent = indentLevel;

    const lineNumber = i + 1;
    result.push({
      lineNumber,
      indentLevel,
      text: `Line ${lineNumber}. ${indentPrefix}${formatPythonLineForSpeech(effective)}`,
    });
  }

  return result;
}
