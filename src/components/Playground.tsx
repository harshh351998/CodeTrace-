import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eraser,
  Eye,
  Gauge,
  Keyboard,
  LayoutGrid,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  ExecutionStatus,
  ExecutionTrace,
  TestCase,
  TestRunResult,
  TraceStep,
} from '../trace/models/trace';
import { pythonRuntime } from '../runtime/python/pythonRuntime';
import { ApiRequestError } from '../config/api';
import { PYTHON_EXAMPLES, STARTER_PROGRAM } from '../examples/pythonExamples';
import { CodeEditor } from './editor/CodeEditor';
import { WhatHappened } from './execution/WhatHappened';
import { WhatChanged } from './execution/WhatChanged';
import { ComplexityView } from './execution/ComplexityView';
import { AdaptiveRuntimeView, RuntimeViewMode } from './execution/AdaptiveRuntimeView';
import { ReadAloudButton, SpeechSettingsPopover } from './execution/ReadAloudButton';
import { ObjectInspector } from './objects/ObjectInspector';
import { ExecutionTimeline } from '../visualization/timeline/ExecutionTimeline';
import { TestsPanel } from './tests/TestsPanel';
import { OutputPanel } from './output/OutputPanel';
import { ActionTooltip } from './ui/ActionTooltip';
import { getCanonicalEventLabel } from '../design/tokens';
import { getEventAccentClass, getEventIcon } from './execution/EventBadge';
import { getReferencingVariables } from '../trace/diff/stateDiff';
import {
  buildCodeNarrationLines,
  buildStepNarration,
} from '../trace/narration/stepNarrator';
import {
  speechService,
  useSpeechSettings,
  useSpeechStatus,
} from '../trace/narration/speechService';
import { ComplexityAnalysis, ComplexityOperation } from '../complexity/models/complexity';
import { getComplexityAnalyzer } from '../complexity/analyzer/registry';
import {
  extractRuntimeComplexityHint,
  hashSourceCode,
} from '../complexity/controlFlow/cfgAnalysis';
import type { ThemeMode } from '../App';

type BottomTab = 'details' | 'tests' | 'output';
type PlaybackSpeed = 0.5 | 1 | 2;

const LS_SPLIT_X = 'codetrace.split.x';
const LS_BOTTOM_H = 'codetrace.bottom.h';
const DEFAULT_SPLIT_X = 45;
const DEFAULT_BOTTOM_H = 148;

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const val = Number(raw);
    if (Number.isFinite(val) && val >= min && val <= max) return val;
  } catch {
    // ignore storage failures
  }
  return fallback;
}

interface PlaygroundProps {
  status: ExecutionStatus;
  theme?: ThemeMode;
  onStatusChange: (status: ExecutionStatus) => void;
  registerRunHandler: (fn: () => void) => void;
}

export const Playground: React.FC<PlaygroundProps> = ({
  status,
  theme = 'light',
  onStatusChange,
  registerRunHandler,
}) => {
  const [source, setSource] = useState<string>(STARTER_PROGRAM);
  const [trace, setTrace] = useState<ExecutionTrace | null>(null);
  const [traceLabel, setTraceLabel] = useState<string | null>(null);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(0);

  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null);
  const [pinnedVars, setPinnedVars] = useState<string[]>([]);
  const [hoveredVar, setHoveredVar] = useState<string | null>(null);
  const [hoveredObjectId, setHoveredObjectId] = useState<string | null>(null);

  const [bottomTab, setBottomTab] = useState<BottomTab>('details');
  const [bottomExpanded, setBottomExpanded] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [jumpTrigger, setJumpTrigger] = useState<number>(0);

  const [examplesOpen, setExamplesOpen] = useState<boolean>(false);
  const [viewMenuOpen, setViewMenuOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);

  // View Mode & Graph controls
  const [viewMode, setViewMode] = useState<RuntimeViewMode>('variables');
  const [showObjectLabels, setShowObjectLabels] = useState<boolean>(true);
  const [fitTrigger, setFitTrigger] = useState<number>(0);
  const [resetGraphTrigger, setResetGraphTrigger] = useState<number>(0);
  const [focusObjectTrigger, setFocusObjectTrigger] = useState<{
    objectId: string;
    seq: number;
  } | null>(null);

  // On-demand Complexity state (independent from runtime execution)
  const [complexityOpen, setComplexityOpen] = useState<boolean>(false);
  const [complexityExpanded, setComplexityExpanded] = useState<boolean>(false);
  const [complexityAnalysis, setComplexityAnalysis] = useState<ComplexityAnalysis | null>(null);
  const [complexityLoading, setComplexityLoading] = useState<boolean>(false);
  const [complexityError, setComplexityError] = useState<string | null>(null);
  const [selectedComplexityOp, setSelectedComplexityOp] = useState<ComplexityOperation | null>(
    null
  );
  const [complexityJumpTrigger, setComplexityJumpTrigger] = useState<number>(0);

  const [tests, setTests] = useState<TestCase[]>([]);
  const [testResults, setTestResults] = useState<Record<string, TestRunResult>>({});
  const [isRunningTests, setIsRunningTests] = useState<boolean>(false);

  const [splitX, setSplitX] = useState<number>(() =>
    readStoredNumber(LS_SPLIT_X, DEFAULT_SPLIT_X, 35, 65)
  );
  const [bottomBodyHeight, setBottomBodyHeight] = useState<number>(() =>
    readStoredNumber(LS_BOTTOM_H, DEFAULT_BOTTOM_H, 116, 280)
  );

  const topSplitRef = useRef<HTMLDivElement | null>(null);
  const examplesMenuRef = useRef<HTMLDivElement | null>(null);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const shortcutsMenuRef = useRef<HTMLDivElement | null>(null);

  const currentStep: TraceStep | null = useMemo(() => {
    if (!trace || trace.steps.length === 0) return null;
    const idx = Math.max(0, Math.min(currentStepIndex, trace.steps.length - 1));
    return trace.steps[idx] ?? null;
  }, [trace, currentStepIndex]);

  const prevStep: TraceStep | null = useMemo(() => {
    if (!trace || currentStepIndex <= 0) return null;
    return trace.steps[currentStepIndex - 1] ?? null;
  }, [trace, currentStepIndex]);

  const stepsUpToCurrent: TraceStep[] = useMemo(() => {
    if (!trace || trace.steps.length === 0) return [];
    return trace.steps.slice(0, currentStepIndex + 1);
  }, [trace, currentStepIndex]);

  const visitedLines = useMemo(() => {
    if (!trace) return [];
    const lines: number[] = [];
    for (let i = 0; i <= currentStepIndex && i < trace.steps.length; i++) {
      lines.push(trace.steps[i].lineno);
    }
    return lines;
  }, [trace, currentStepIndex]);

  const linkedLines = useMemo(() => {
    const names = new Set<string>();
    if (hoveredVar) {
      names.add(hoveredVar);
    } else if (currentStep && (hoveredObjectId || selectedObjectId)) {
      const targetOid = hoveredObjectId ?? selectedObjectId;
      if (targetOid) {
        const refs = getReferencingVariables(targetOid, currentStep.frames, currentStep.objects);
        for (const r of refs) {
          const base = r.split(/[.[]/)[0];
          const clean = base.includes('.') ? base.split('.').pop() ?? base : base;
          if (clean) names.add(clean);
        }
        for (const frame of currentStep.frames) {
          for (const [vn, val] of Object.entries(frame.variables)) {
            if (val.kind === 'ref' && val.objectId === targetOid) {
              names.add(vn);
            }
          }
        }
      }
    }

    if (names.size === 0) return [];

    const sourceLines = source.split('\n');
    const matched: number[] = [];
    const patterns = Array.from(names).map(
      (n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`)
    );

    for (let i = 0; i < sourceLines.length; i++) {
      const trimmed = sourceLines[i].trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      if (patterns.some((re) => re.test(sourceLines[i]))) {
        matched.push(i + 1);
      }
    }
    return matched;
  }, [hoveredVar, hoveredObjectId, selectedObjectId, currentStep, source]);

  const selectedObject = useMemo(() => {
    if (!currentStep || !selectedObjectId) return null;
    return currentStep.objects[selectedObjectId] ?? null;
  }, [currentStep, selectedObjectId]);

  // Close menus on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (examplesMenuRef.current && !examplesMenuRef.current.contains(target)) {
        setExamplesOpen(false);
      }
      if (viewMenuRef.current && !viewMenuRef.current.contains(target)) {
        setViewMenuOpen(false);
      }
      if (shortcutsMenuRef.current && !shortcutsMenuRef.current.contains(target)) {
        setShortcutsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Playback timer (single timer guaranteed)
  useEffect(() => {
    if (!isPlaying || !trace || trace.steps.length === 0) return;
    if (currentStepIndex >= trace.steps.length - 1) {
      setIsPlaying(false);
      return;
    }
    const intervalMs = speed === 0.5 ? 1300 : speed === 1 ? 700 : 320;
    const timer = setInterval(() => {
      setCurrentStepIndex((prev) => {
        if (!trace || prev >= trace.steps.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => clearInterval(timer);
  }, [isPlaying, speed, trace, currentStepIndex]);

  useEffect(() => {
    if (currentStep) {
      setSelectedFrameId(currentStep.activeFrameId);
    }
  }, [currentStep?.step]);

  const speechStatus = useSpeechStatus();
  const speechSettings = useSpeechSettings();

  // Stop speech cleanly on unmount
  useEffect(() => {
    return () => {
      speechService.stop();
    };
  }, []);

  // Stop active speech cleanly whenever the user navigates steps or trace resets
  useEffect(() => {
    speechService.stop();
  }, [currentStepIndex, trace?.executionId]);

  useEffect(() => {
    if (!complexityOpen) {
      speechService.stopSource('complexity');
    }
  }, [complexityOpen]);

  const isComplexityStale = Boolean(
    complexityAnalysis && complexityAnalysis.analyzedSourceHash !== hashSourceCode(source)
  );

  const narrationText = useMemo(() => {
    if (!currentStep) return '';
    const nextStep =
      trace && currentStepIndex + 1 < trace.steps.length
        ? trace.steps[currentStepIndex + 1]
        : null;
    return buildStepNarration({
      step: currentStep,
      prevStep,
      nextStep,
      stepIndex: currentStepIndex,
      totalSteps: trace?.steps.length ?? 0,
      allSteps: trace?.steps,
    });
  }, [currentStep, prevStep, trace, currentStepIndex]);

  const runComplexityAnalysis = useCallback(
    async (targetSource: string) => {
      const analyzer = getComplexityAnalyzer('python');
      if (!analyzer) return;
      setComplexityLoading(true);
      setComplexityError(null);
      setSelectedComplexityOp(null);
      try {
        const runtimeHint =
          trace && status !== 'Ready' ? extractRuntimeComplexityHint(trace) : null;
        const result = await analyzer.analyze(targetSource, runtimeHint);
        setComplexityAnalysis(result);
      } catch (err) {
        setComplexityError(
          err instanceof Error ? err.message : 'Unable to analyze code complexity.'
        );
      } finally {
        setComplexityLoading(false);
      }
    },
    [trace, status]
  );

  const handleToggleComplexity = () => {
    if (complexityOpen && !isComplexityStale) {
      setComplexityOpen(false);
      setSelectedComplexityOp(null);
      return;
    }
    setComplexityOpen(true);
    if (!complexityAnalysis || isComplexityStale) {
      void runComplexityAnalysis(source);
    }
  };

  const handleSourceChange = (nextSource: string) => {
    if (nextSource !== source) {
      setTestResults({});
      speechService.stopSource('code');
    }
    setSource(nextSource);
    setIsPlaying(false);
    setSelectedComplexityOp(null);
    setComplexityError(null);
    if (!complexityOpen) {
      setComplexityAnalysis(null);
    }
    if (status !== 'Ready') {
      onStatusChange('Ready');
    }
  };

  const handleRun = useCallback(async () => {
    if (status === 'Running') return;
    speechService.stop();
    setIsPlaying(false);
    setTraceLabel(null);
    setSelectedObjectId(null);
    setSelectedFrameId(null);
    setHoveredVar(null);
    setHoveredObjectId(null);
    setResetGraphTrigger((n) => n + 1);

    if (!source.trim()) {
      onStatusChange('Error');
      setTrace({
        executionId: `empty-${Date.now()}`,
        language: 'python',
        status: 'Error',
        steps: [],
        stdout: '',
        error: {
          type: 'EmptySourceError',
          message: 'Please enter Python code before clicking Run.',
          lineno: 1,
        },
      });
      setCurrentStepIndex(0);
      setBottomTab('output');
      setBottomExpanded(true);
      return;
    }

    onStatusChange('Running');
    setTrace(null);
    setCurrentStepIndex(0);
    try {
      const result = await pythonRuntime.execute(source);
      setTrace(result);
      setCurrentStepIndex(0);
      onStatusChange(result.status);
      if (result.error && result.steps.length === 0) {
        setBottomTab('output');
        setBottomExpanded(true);
      } else if (!result.error) {
        setBottomTab((prev) => (prev === 'output' ? 'details' : prev));
      }
    } catch (err) {
      const errType = err instanceof ApiRequestError ? err.errorType : 'ExecutionError';
      const errMsg = err instanceof Error ? err.message : 'Execution failed.';
      onStatusChange('Error');
      setTrace({
        executionId: `err-${Date.now()}`,
        language: 'python',
        status: 'Error',
        steps: [],
        stdout: '',
        error: {
          type: errType,
          message: errMsg,
          lineno: 1,
        },
      });
      setBottomTab('output');
      setBottomExpanded(true);
    }
  }, [source, status, onStatusChange]);

  const runRef = useRef(handleRun);
  runRef.current = handleRun;
  useEffect(() => {
    registerRunHandler(() => runRef.current());
  }, [registerRunHandler]);

  const totalSteps = trace?.steps.length ?? 0;
  const canStepPrev = status !== 'Running' && totalSteps > 0 && currentStepIndex > 0;
  const canStepNext = status !== 'Running' && totalSteps > 0 && currentStepIndex < totalSteps - 1;
  const canPlay = status !== 'Running' && totalSteps > 0;

  // Global Keyboard Navigation (skipped while typing in editor or form fields)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const isEditingText =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        (el as HTMLElement | null)?.isContentEditable === true ||
        (el?.closest('.monaco-editor') !== null && !e.ctrlKey && !e.metaKey);

      if (isEditingText) return;

      if (e.key === 'ArrowLeft') {
        if (canStepPrev) {
          e.preventDefault();
          setIsPlaying(false);
          setCurrentStepIndex((i) => Math.max(0, i - 1));
        }
      } else if (e.key === 'ArrowRight') {
        if (canStepNext) {
          e.preventDefault();
          setIsPlaying(false);
          setCurrentStepIndex((i) => Math.min(totalSteps - 1, i + 1));
        }
      } else if (e.key === ' ') {
        if (canPlay) {
          e.preventDefault();
          if (currentStepIndex >= totalSteps - 1) {
            setCurrentStepIndex(0);
            setIsPlaying(true);
          } else {
            setIsPlaying((p) => !p);
          }
        }
      } else if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        runRef.current();
      } else if (e.key === 'Escape') {
        setIsPlaying(false);
        setExamplesOpen(false);
        setViewMenuOpen(false);
        setShortcutsOpen(false);
        setSelectedObjectId(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canStepPrev, canStepNext, canPlay, currentStepIndex, totalSteps]);

  const handleSelectExample = (exampleId: string) => {
    const found = PYTHON_EXAMPLES.find((ex) => ex.id === exampleId);
    if (!found) return;
    speechService.stop();
    setExamplesOpen(false);
    setIsPlaying(false);
    setSource(found.source);
    setTrace(null);
    setTraceLabel(null);
    setCurrentStepIndex(0);
    setSelectedObjectId(null);
    setSelectedFrameId(null);
    setComplexityAnalysis(null);
    setSelectedComplexityOp(null);
    setComplexityError(null);
    if (complexityOpen) {
      void runComplexityAnalysis(found.source);
    }
    onStatusChange('Ready');
    setTestResults({});
  };

  const handleResetLayout = () => {
    setSplitX(DEFAULT_SPLIT_X);
    setBottomBodyHeight(DEFAULT_BOTTOM_H);
    try {
      localStorage.removeItem(LS_SPLIT_X);
      localStorage.removeItem(LS_BOTTOM_H);
    } catch {
      // ignore
    }
  };

  const startDragX = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = topSplitRef.current;
    if (!container) return;

    const onMove = (moveEvent: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.max(35, Math.min(65, Math.round(pct * 10) / 10));
      setSplitX(clamped);
      try {
        localStorage.setItem(LS_SPLIT_X, String(clamped));
      } catch {
        // ignore
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startDragY = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = bottomBodyHeight;

    const onMove = (moveEvent: MouseEvent) => {
      const delta = startY - moveEvent.clientY;
      const clamped = Math.max(116, Math.min(280, Math.round(startH + delta)));
      setBottomBodyHeight(clamped);
      try {
        localStorage.setItem(LS_BOTTOM_H, String(clamped));
      } catch {
        // ignore
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleTogglePin = (varName: string) => {
    setPinnedVars((prev) =>
      prev.includes(varName) ? prev.filter((v) => v !== varName) : [...prev, varName]
    );
  };

  const handleRunTest = async (test: TestCase) => {
    setIsRunningTests(true);
    try {
      const results = await pythonRuntime.runTests(source, [test]);
      if (results[0]) {
        setTestResults((prev) => ({ ...prev, [test.id]: results[0] }));
      }
    } finally {
      setIsRunningTests(false);
    }
  };

  const handleRunAllTests = async () => {
    if (tests.length === 0) return;
    setIsRunningTests(true);
    try {
      const results = await pythonRuntime.runTests(source, tests);
      const next: Record<string, TestRunResult> = {};
      for (const r of results) {
        next[r.id] = r;
      }
      setTestResults(next);
    } finally {
      setIsRunningTests(false);
    }
  };

  const handleInspectTestTrace = (testTrace: ExecutionTrace, label: string) => {
    setIsPlaying(false);
    setTrace(testTrace);
    setTraceLabel(`Test: ${label}`);
    setCurrentStepIndex(0);
    onStatusChange(testTrace.status);
    setSelectedObjectId(null);
  };

  const handleJumpToError = (lineno: number) => {
    if (trace) {
      const errIdx = trace.steps.findIndex(
        (s) =>
          s.lineno === lineno &&
          (s.eventType === 'ExceptionThrown' || s.eventType === 'RuntimeError')
      );
      if (errIdx >= 0) {
        setCurrentStepIndex(errIdx);
      }
    }
    setJumpTrigger((n) => n + 1);
  };

  const handleSelectBottomTab = (tab: BottomTab) => {
    if (bottomTab === tab && bottomExpanded) {
      setBottomExpanded(false);
    } else {
      setBottomTab(tab);
      setBottomExpanded(true);
    }
  };

  const passedTestCount = tests.filter((t) => testResults[t.id]?.passed).length;
  const ranTestCount = tests.filter((t) => testResults[t.id] !== undefined).length;
  const hasOutputBadge = Boolean(currentStep && currentStep.stdout.trim().length > 0);
  const currentEventLabel = currentStep
    ? getCanonicalEventLabel(currentStep.eventType)
    : null;

  const currentStepHasDiffs = Boolean(currentStep && currentStep.diffs.length > 0);

  return (
    <div className="flex-1 min-h-0 min-w-0 w-full flex flex-col bg-[#F8FAFC] dark:bg-[#090D16] overflow-hidden">
      {/* EDITOR & EXECUTION TOOLBAR (Replay controls anchored near top of workspace) */}
      <div className="min-h-10 shrink-0 w-full min-w-0 bg-white dark:bg-[#0F141F] border-b border-slate-200 dark:border-slate-800 px-3 py-1.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-4 gap-y-1.5">
        {/* Left: File, Examples, Reset, Clear, Read Code */}
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap sm:flex-nowrap">
          <span className="font-mono-code text-xs font-medium text-slate-800 dark:text-slate-200 px-1.5 whitespace-nowrap shrink-0">
            Python · main.py
          </span>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5" aria-hidden="true" />

          <div ref={examplesMenuRef} className="relative">
            <ActionTooltip label="Load a Python example">
              <button
                type="button"
                onClick={() => setExamplesOpen((o) => !o)}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A2233] rounded transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                <span>Examples</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
              </button>
            </ActionTooltip>

            {examplesOpen && (
              <div className="absolute left-0 top-full mt-1 w-44 py-1 bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 rounded-md shadow-md z-30 max-h-72 overflow-y-auto">
                {PYTHON_EXAMPLES.map((ex) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => handleSelectExample(ex.id)}
                    className="w-full text-left px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1A2233] hover:text-slate-900 dark:hover:text-white transition-colors"
                  >
                    {ex.title}
                  </button>
                ))}
              </div>
            )}
          </div>

          <ActionTooltip label="Reset to starter code">
            <button
              type="button"
              onClick={() => {
                speechService.stop();
                handleSourceChange(STARTER_PROGRAM);
                setTrace(null);
                setTraceLabel(null);
                setCurrentStepIndex(0);
                setSelectedObjectId(null);
                setSelectedFrameId(null);
                setHoveredVar(null);
                setHoveredObjectId(null);
                setTestResults({});
                setComplexityAnalysis(null);
                setSelectedComplexityOp(null);
                setComplexityError(null);
                setResetGraphTrigger((n) => n + 1);
              }}
              aria-label="Reset editor to starter code"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A2233] rounded transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </ActionTooltip>

          <ActionTooltip label="Clear editor">
            <button
              type="button"
              onClick={() => {
                speechService.stop();
                handleSourceChange('');
                setTrace(null);
                setTraceLabel(null);
                setCurrentStepIndex(0);
                setSelectedObjectId(null);
                setSelectedFrameId(null);
                setHoveredVar(null);
                setHoveredObjectId(null);
                setTestResults({});
                setComplexityAnalysis(null);
                setSelectedComplexityOp(null);
                setComplexityError(null);
                setResetGraphTrigger((n) => n + 1);
              }}
              aria-label="Clear code editor"
              className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A2233] rounded transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
            >
              <Eraser className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          </ActionTooltip>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5" aria-hidden="true" />

          <ReadAloudButton
            sourceId="code"
            narrationText={source.trim()}
            idleLabel="Read Code"
            tooltip="Read source code aloud"
            readAriaLabel="Read source code aloud"
            compact
            onStart={() => {
              const lines = buildCodeNarrationLines(source, {
                includeComments: speechSettings.includeComments,
              });
              speechService.speakCodeLines(lines);
            }}
          />
          <SpeechSettingsPopover align="left" />
        </div>

        {/* Center-Right: Replay Controls (fixed width & position across steps) + Speed + Step Counter + View + Complexity */}
        <div className="flex items-center gap-3 ml-auto shrink-0 flex-wrap sm:flex-nowrap">
          <div
            role="group"
            aria-label="Execution replay controls"
            className="inline-flex items-center bg-slate-100 dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 rounded-md p-0.5 gap-0.5 shrink-0"
          >
            <ActionTooltip label="Previous step" shortcut="←">
              <button
                type="button"
                disabled={!canStepPrev}
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentStepIndex((i) => Math.max(0, i - 1));
                }}
                aria-label="Previous step"
                className="inline-flex items-center justify-center gap-1 px-1.5 xl:px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-[#1A2233] rounded disabled:opacity-35 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden xl:inline">Prev</span>
              </button>
            </ActionTooltip>

            <ActionTooltip label={isPlaying ? 'Pause playback' : 'Play trace'} shortcut="Space">
              <button
                type="button"
                disabled={!canPlay}
                onClick={() => {
                  if (currentStepIndex >= totalSteps - 1) {
                    setCurrentStepIndex(0);
                    setIsPlaying(true);
                  } else {
                    setIsPlaying((p) => !p);
                  }
                }}
                aria-label={isPlaying ? 'Pause playback' : 'Play execution trace'}
                className="inline-flex items-center justify-center gap-1 px-1.5 xl:w-[64px] py-1 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-[#1A2233] rounded disabled:opacity-35 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                {isPlaying ? (
                  <Pause className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Play className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="hidden xl:inline">{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
            </ActionTooltip>

            <ActionTooltip label="Next step" shortcut="→">
              <button
                type="button"
                disabled={!canStepNext}
                onClick={() => {
                  setIsPlaying(false);
                  setCurrentStepIndex((i) => Math.min(totalSteps - 1, i + 1));
                }}
                aria-label="Next step"
                className="inline-flex items-center justify-center gap-1 px-1.5 xl:px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-[#1A2233] rounded disabled:opacity-35 transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                <span className="hidden xl:inline">Next</span>
                <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </ActionTooltip>
          </div>

          {/* Playback Speed */}
          <div className="hidden md:inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-[#131A26] border border-slate-200/80 dark:border-slate-700/80 rounded text-[11px] shrink-0">
            {([0.5, 1, 2] as PlaybackSpeed[]).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setSpeed(spd)}
                className={`px-1.5 py-0.5 rounded tabular-nums transition-colors ${
                  speed === spd
                    ? 'bg-white dark:bg-[#1A2233] text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          {/* Fixed-width Step Counter so Previous/Next never shift across steps */}
          <div className="min-w-[82px] text-center text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap shrink-0">
            {totalSteps > 0 ? `Step ${currentStepIndex + 1} / ${totalSteps}` : 'Step 0 / 0'}
          </div>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />

          {/* Compact View Menu */}
          <div ref={viewMenuRef} className="relative">
            <ActionTooltip label="Visualization view options">
              <button
                type="button"
                onClick={() => setViewMenuOpen((o) => !o)}
                aria-label="View options"
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A2233] rounded transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                <Eye className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">View</span>
                <ChevronDown className="w-3 h-3 text-slate-400 dark:text-slate-500" />
              </button>
            </ActionTooltip>

            {viewMenuOpen && (
              <div className="absolute right-0 top-full mt-1 w-48 py-1 bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 rounded-md shadow-md z-30 text-xs">
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Mode
                </div>
                {(
                  [
                    { id: 'variables', label: 'Variables' },
                    { id: 'objects', label: 'Objects' },
                    { id: 'graph', label: 'Graph' },
                    { id: 'stack', label: 'Call Stack' },
                    { id: 'changes', label: 'Changes' },
                  ] as Array<{ id: RuntimeViewMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      setViewMode(mode.id);
                      setViewMenuOpen(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1A2233] flex items-center justify-between"
                  >
                    <span>{mode.label}</span>
                    {viewMode === mode.id && (
                      <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    )}
                  </button>
                ))}
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => setShowObjectLabels((v) => !v)}
                  className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1A2233] flex items-center justify-between"
                >
                  <span>Show Object Labels</span>
                  {showObjectLabels && (
                    <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                  )}
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setFitTrigger((n) => n + 1);
                    setViewMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1A2233]"
                >
                  Fit Graph
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResetGraphTrigger((n) => n + 1);
                    setViewMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1A2233]"
                >
                  Reset Graph Layout
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleResetLayout();
                    setViewMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1A2233] flex items-center gap-1.5"
                >
                  <LayoutGrid className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                  <span>Reset Layout</span>
                </button>
              </div>
            )}
          </div>

          <ActionTooltip label="Analyze time and space complexity">
            <button
              type="button"
              onClick={handleToggleComplexity}
              aria-pressed={complexityOpen}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
                complexityOpen
                  ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A2233]'
              }`}
            >
              <Gauge className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Complexity</span>
            </button>
          </ActionTooltip>

          {/* Compact Keyboard Shortcuts Popover */}
          <div ref={shortcutsMenuRef} className="relative hidden sm:block">
            <ActionTooltip label="Keyboard shortcuts">
              <button
                type="button"
                onClick={() => setShortcutsOpen((o) => !o)}
                aria-label="Keyboard shortcuts"
                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A2233] rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
              >
                <Keyboard className="w-3.5 h-3.5" />
              </button>
            </ActionTooltip>

            {shortcutsOpen && (
              <div className="absolute right-0 top-full mt-1 w-52 p-2.5 bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 rounded-md shadow-md z-30 text-xs space-y-1.5">
                <div className="font-semibold text-slate-800 dark:text-slate-100 pb-1 border-b border-slate-100 dark:border-slate-800">
                  Keyboard Shortcuts
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>Previous step</span>
                  <kbd className="font-mono-code text-[11px] bg-slate-100 dark:bg-[#1A2233] text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded">
                    ←
                  </kbd>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>Next step</span>
                  <kbd className="font-mono-code text-[11px] bg-slate-100 dark:bg-[#1A2233] text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded">
                    →
                  </kbd>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>Play / Pause</span>
                  <kbd className="font-mono-code text-[11px] bg-slate-100 dark:bg-[#1A2233] text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded">
                    Space
                  </kbd>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>Run code</span>
                  <kbd className="font-mono-code text-[11px] bg-slate-100 dark:bg-[#1A2233] text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded">
                    R / ⌘↵
                  </kbd>
                </div>
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                  <span>Stop playback</span>
                  <kbd className="font-mono-code text-[11px] bg-slate-100 dark:bg-[#1A2233] text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded">
                    Esc
                  </kbd>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* WORKSPACE REGION BELOW STICKY TOOLBAR */}
      <div className="flex-1 min-h-0 min-w-0 w-full flex flex-col overflow-y-auto overflow-x-hidden">
      {/* MAIN WORKSPACE: Two Columns (Default 45% Code | 55% Runtime) */}
      <div
        ref={topSplitRef}
        className="shrink-0 md:shrink md:flex-1 min-w-0 w-full md:min-h-[200px] flex flex-col md:flex-row md:overflow-hidden"
      >
        {/* LEFT COLUMN: Code Editor */}
        <div
          style={{ ['--left-pct' as string]: `${splitX}%` }}
          className="h-[240px] md:h-full md:w-[var(--left-pct)] md:min-w-[280px] shrink-0 border-b md:border-b-0 border-slate-200 dark:border-slate-800 min-w-0 min-h-0 overflow-hidden"
        >
          <CodeEditor
            source={source}
            theme={theme}
            onChange={handleSourceChange}
            currentLine={currentStep?.lineno ?? null}
            speakingLine={
              speechStatus.activeSource === 'code' ? speechStatus.speakingLine : null
            }
            visitedLines={visitedLines}
            linkedLines={linkedLines}
            complexityHighlightLines={
              complexityOpen && !isComplexityStale && selectedComplexityOp
                ? selectedComplexityOp.lines
                : []
            }
            complexityJumpTrigger={complexityJumpTrigger}
            errorLine={trace?.error?.lineno ?? null}
            jumpTrigger={jumpTrigger}
            onRunShortcut={handleRun}
          />
        </div>

        {/* Vertical Resizable Divider */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize code editor and runtime visualization"
          onMouseDown={startDragX}
          className="hidden md:flex w-1.5 shrink-0 bg-slate-100 dark:bg-[#131A26] hover:bg-sky-200 dark:hover:bg-sky-900/60 border-x border-slate-200 dark:border-slate-800 cursor-col-resize items-center justify-center transition-colors"
        >
          <span className="w-0.5 h-6 bg-slate-300 dark:bg-slate-700 rounded-full" />
        </div>

        {/* RIGHT COLUMN: Contained Runtime Visualization + Optional Object Inspector */}
        <div className="h-[280px] md:h-full md:flex-1 md:min-w-[320px] shrink-0 min-w-0 min-h-0 flex bg-white dark:bg-[#0F141F] overflow-hidden relative">
          <div className="flex-1 min-w-0 h-full overflow-hidden">
            <AdaptiveRuntimeView
              executionId={trace?.executionId ?? null}
              step={currentStep}
              stepsUpToCurrent={stepsUpToCurrent}
              viewMode={viewMode}
              onChangeViewMode={setViewMode}
              theme={theme}
              selectedObjectId={selectedObjectId}
              selectedFrameId={selectedFrameId}
              showVariables
              showCallStack
              showObjectLabels={showObjectLabels}
              pinnedVars={pinnedVars}
              fitTrigger={fitTrigger}
              resetGraphTrigger={resetGraphTrigger}
              focusObjectTrigger={focusObjectTrigger}
              onSelectObject={setSelectedObjectId}
              onSelectFrame={setSelectedFrameId}
              onTogglePin={handleTogglePin}
              onHoverVariable={setHoveredVar}
              onHoverObject={setHoveredObjectId}
              onJumpToStep={(idx) => {
                setIsPlaying(false);
                setCurrentStepIndex(idx);
              }}
            />
          </div>

          {selectedObject && currentStep && (
            <ObjectInspector
              object={selectedObject}
              allObjects={currentStep.objects}
              frames={currentStep.frames}
              onSelectObject={(oid) => setSelectedObjectId(oid)}
              onFocusObject={(oid) => {
                if (viewMode !== 'graph') {
                  setViewMode('graph');
                }
                setFocusObjectTrigger((prev) => ({
                  objectId: oid,
                  seq: (prev?.seq ?? 0) + 1,
                }));
              }}
              onClose={() => setSelectedObjectId(null)}
            />
          )}
        </div>

      </div>

      {/* Horizontal Resizer (when bottom contextual panel is expanded) */}
      {bottomExpanded && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize explanation and context panel"
          onMouseDown={startDragY}
          className="hidden md:flex h-1.5 shrink-0 bg-slate-100 dark:bg-[#131A26] hover:bg-sky-200 dark:hover:bg-sky-900/60 border-t border-slate-200 dark:border-slate-800 cursor-row-resize items-center justify-center transition-colors"
        >
          <span className="h-0.5 w-8 bg-slate-300 dark:bg-slate-700 rounded-full" />
        </div>
      )}

      {/* COMPACT CONTEXTUAL PANEL BELOW WORKSPACE: What Happened / What Changed | Tests | Output */}
      <div className="shrink-0 bg-white dark:bg-[#0F141F] border-t border-slate-200 dark:border-slate-800 flex flex-col">
        <div className="h-9 shrink-0 px-3 sm:px-4 flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 overflow-x-auto">
          <div className="flex items-center gap-5 h-full shrink-0">
            <button
              type="button"
              onClick={() => handleSelectBottomTab('details')}
              className={`relative h-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                bottomExpanded && bottomTab === 'details'
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              What Happened &amp; Changed
              {bottomExpanded && bottomTab === 'details' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-600 dark:bg-sky-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSelectBottomTab('tests')}
              className={`relative h-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                bottomExpanded && bottomTab === 'tests'
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Tests
              {ranTestCount > 0 && (
                <span className="ml-1.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {passedTestCount}/{tests.length}
                </span>
              )}
              {bottomExpanded && bottomTab === 'tests' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-600 dark:bg-sky-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSelectBottomTab('output')}
              className={`relative h-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                bottomExpanded && bottomTab === 'output'
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              Output
              {trace?.error ? (
                <span className="ml-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                  · Error
                </span>
              ) : hasOutputBadge ? (
                <span className="ml-1.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                  · output
                </span>
              ) : null}
              {bottomExpanded && bottomTab === 'output' && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-600 dark:bg-sky-400" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {currentStep && (
              <span
                className={`hidden sm:inline-flex items-center gap-1 text-[11px] font-medium tabular-nums ${getEventAccentClass(
                  currentStep.eventType
                )}`}
              >
                {getEventIcon(currentStep.eventType, 'w-3 h-3 shrink-0')}
                <span>
                  Step {currentStep.step} · {currentEventLabel}
                </span>
              </span>
            )}
            {trace?.status === 'Executed' && currentStepIndex === totalSteps - 1 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                <Check className="w-3.5 h-3.5" />
                <span>Program finished</span>
              </span>
            )}
            {traceLabel && (
              <span className="hidden sm:inline text-[11px] text-sky-700 dark:text-sky-400 font-medium whitespace-nowrap">
                {traceLabel}
              </span>
            )}
            {currentStep && (
              <ReadAloudButton
                sourceId="step"
                narrationText={narrationText}
                idleLabel="Read Aloud"
                tooltip="Read current step aloud"
                readAriaLabel="Read current step aloud"
              />
            )}
            <button
              type="button"
              onClick={() => setBottomExpanded((e) => !e)}
              aria-label={bottomExpanded ? 'Collapse context panel' : 'Expand context panel'}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
            >
              <span>{bottomExpanded ? 'Collapse' : 'Expand'}</span>
              {bottomExpanded ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {bottomExpanded && (
          <div
            style={{ height: `${bottomBodyHeight}px` }}
            className="shrink-0 overflow-y-auto px-4 py-2.5 bg-white dark:bg-[#0F141F]"
          >
            {bottomTab === 'details' && (
              currentStep ? (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                  <div
                    className={`${
                      currentStepHasDiffs ? 'md:col-span-7' : 'md:col-span-8'
                    } min-w-0 space-y-1`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                        What Happened
                      </span>
                      {currentStep.sourceLine && (
                        <code className="font-mono-code text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[320px]">
                          L{currentStep.lineno}: {currentStep.sourceLine}
                        </code>
                      )}
                    </div>
                    <WhatHappened
                      step={currentStep}
                      prevStep={prevStep}
                      hasRun={trace !== null}
                      onJumpToError={handleJumpToError}
                    />
                  </div>

                  <div
                    className={`${
                      currentStepHasDiffs ? 'md:col-span-5' : 'md:col-span-4'
                    } md:border-l md:border-slate-200 dark:md:border-slate-800 md:pl-4 min-w-0 space-y-1`}
                  >
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
                      What Changed
                    </div>
                    <WhatChanged
                      step={currentStep}
                      selectedFrameId={selectedFrameId}
                      onSelectFrame={setSelectedFrameId}
                      onSelectObject={(oid) => setSelectedObjectId(oid)}
                      pinnedVars={pinnedVars}
                      onTogglePin={handleTogglePin}
                      compact
                    />
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 py-1">
                  <span>Run your code to see what happened and what changed at each execution step.</span>
                  <span className="text-slate-400 dark:text-slate-500 hidden sm:inline">
                    Shortcut: R or ⌘↵
                  </span>
                </div>
              )
            )}
            {bottomTab === 'tests' && (
              <TestsPanel
                tests={tests}
                results={testResults}
                isRunningTests={isRunningTests}
                onAddTest={(t) => setTests((prev) => [...prev, t])}
                onDeleteTest={(id) => {
                  setTests((prev) => prev.filter((t) => t.id !== id));
                  setTestResults((prev) => {
                    const next = { ...prev };
                    delete next[id];
                    return next;
                  });
                }}
                onRunTest={handleRunTest}
                onRunAllTests={handleRunAllTests}
                onInspectTrace={handleInspectTestTrace}
              />
            )}
            {bottomTab === 'output' && (
              <OutputPanel
                stdout={currentStep ? currentStep.stdout : trace?.stdout ?? ''}
                error={trace?.error ?? null}
                hasRun={trace !== null}
                onJumpToError={handleJumpToError}
              />
            )}
          </div>
        )}
      </div>

      {/* COMPACT IN-FLOW COMPLEXITY PANEL (never overlays or hides execution UI) */}
      {complexityOpen && (
        <ComplexityView
          analysis={complexityAnalysis}
          isAnalyzing={complexityLoading}
          isStale={isComplexityStale}
          errorMessage={complexityError}
          currentStep={currentStep}
          selectedOperationId={selectedComplexityOp?.id ?? null}
          expanded={complexityExpanded}
          onToggleExpanded={() => setComplexityExpanded((e) => !e)}
          onSelectOperation={(op) => {
            setSelectedComplexityOp(op);
            if (op) {
              setComplexityJumpTrigger((n) => n + 1);
            }
          }}
          onReanalyze={() => void runComplexityAnalysis(source)}
          onClose={() => {
            setComplexityOpen(false);
            setComplexityExpanded(false);
            setSelectedComplexityOp(null);
          }}
        />
      )}
      </div>

      {/* EXECUTION TIMELINE: Compact Horizontal Scroller */}
      <ExecutionTimeline
        steps={trace?.steps ?? []}
        currentStepIndex={currentStepIndex}
        onSelectStep={(idx) => {
          setIsPlaying(false);
          setCurrentStepIndex(idx);
        }}
      />
    </div>
  );
};
