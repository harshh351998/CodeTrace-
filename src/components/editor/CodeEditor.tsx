import React, { useEffect, useRef } from 'react';
import Editor, { BeforeMount, loader, OnMount } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import { ThemeMode } from '../../App';

if (typeof window !== 'undefined' && !(window as unknown as { MonacoEnvironment?: unknown }).MonacoEnvironment) {
  (window as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
    getWorker() {
      const blob = new Blob(['self.onmessage = function() {};'], { type: 'application/javascript' });
      return new Worker(URL.createObjectURL(blob));
    },
  };
}
loader.config({ monaco });

const DARK_THEME_NAME = 'codetrace-dark';

function ensureDarkTheme(monacoInstance: typeof monaco) {
  monacoInstance.editor.defineTheme(DARK_THEME_NAME, {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'keyword', foreground: 'C084FC', fontStyle: 'bold' },
      { token: 'keyword.control', foreground: 'C084FC' },
      { token: 'string', foreground: '4ADE80' },
      { token: 'number', foreground: 'FB923C' },
      { token: 'comment', foreground: '64748B', fontStyle: 'italic' },
      { token: 'identifier', foreground: 'E2E8F0' },
      { token: 'type.identifier', foreground: '60A5FA' },
      { token: 'delimiter', foreground: '94A3B8' },
      { token: 'operator', foreground: '38BDF8' },
    ],
    colors: {
      'editor.background': '#0D1117',
      'editor.foreground': '#E6EDF3',
      'editorLineNumber.foreground': '#475569',
      'editorLineNumber.activeForeground': '#CBD5E1',
      'editorGutter.background': '#0D1117',
      'editor.lineHighlightBackground': '#0D111700',
      'editor.selectionBackground': '#1D4ED844',
      'editorCursor.foreground': '#38BDF8',
      'editorIndentGuide.background1': '#1E293B',
    },
  });
}

interface CodeEditorProps {
  source: string;
  onChange: (value: string) => void;
  currentLine: number | null;
  speakingLine?: number | null;
  visitedLines: number[];
  linkedLines?: number[];
  complexityHighlightLines?: number[];
  complexityJumpTrigger?: number;
  errorLine: number | null;
  jumpTrigger?: number;
  theme?: ThemeMode;
  onRunShortcut?: () => void;
}

export const CodeEditor: React.FC<CodeEditorProps> = ({
  source,
  onChange,
  currentLine,
  speakingLine = null,
  visitedLines,
  linkedLines = [],
  complexityHighlightLines = [],
  complexityJumpTrigger = 0,
  errorLine,
  jumpTrigger,
  theme = 'light',
  onRunShortcut,
}) => {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<monaco.editor.IEditorDecorationsCollection | null>(null);
  const runShortcutRef = useRef(onRunShortcut);
  runShortcutRef.current = onRunShortcut;

  const handleBeforeMount: BeforeMount = (monacoInstance) => {
    ensureDarkTheme(monacoInstance);
  };

  const handleMount: OnMount = (editor, monacoInstance) => {
    ensureDarkTheme(monacoInstance);
    editorRef.current = editor;
    decorationsRef.current = editor.createDecorationsCollection([]);
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
      runShortcutRef.current?.();
    });
  };

  useEffect(() => {
    const editor = editorRef.current;
    const collection = decorationsRef.current;
    if (!editor || !collection) return;

    const model = editor.getModel();
    if (!model) return;
    const lineCount = model.getLineCount();

    const newDecorations: monaco.editor.IModelDeltaDecoration[] = [];

    const visitedSet = new Set(visitedLines);
    const linkedSet = new Set(linkedLines);
    const complexitySet = new Set(complexityHighlightLines);

    for (const ln of visitedSet) {
      if (
        ln >= 1 &&
        ln <= lineCount &&
        ln !== currentLine &&
        ln !== errorLine &&
        !linkedSet.has(ln) &&
        !complexitySet.has(ln)
      ) {
        newDecorations.push({
          range: new monaco.Range(ln, 1, ln, 1),
          options: {
            isWholeLine: true,
            className: 'codetrace-visited-line',
          },
        });
      }
    }

    for (const ln of linkedSet) {
      if (ln >= 1 && ln <= lineCount && ln !== currentLine && !complexitySet.has(ln)) {
        newDecorations.push({
          range: new monaco.Range(ln, 1, ln, 1),
          options: {
            isWholeLine: true,
            className: 'codetrace-linked-line',
          },
        });
      }
    }

    for (const ln of complexitySet) {
      if (ln >= 1 && ln <= lineCount && ln !== currentLine) {
        newDecorations.push({
          range: new monaco.Range(ln, 1, ln, 1),
          options: {
            isWholeLine: true,
            className: 'codetrace-current-line',
          },
        });
      }
    }

    const activeLn = errorLine && currentLine === errorLine ? errorLine : currentLine;
    if (activeLn && activeLn >= 1 && activeLn <= lineCount) {
      const isErr = errorLine !== null && activeLn === errorLine;
      newDecorations.push({
        range: new monaco.Range(activeLn, 1, activeLn, 1),
        options: {
          isWholeLine: true,
          className: isErr ? 'codetrace-current-line-error' : 'codetrace-current-line',
          glyphMarginClassName: isErr ? 'codetrace-glyph-error' : 'codetrace-glyph-active',
        },
      });
      editor.revealLineInCenterIfOutsideViewport(activeLn);
    } else if (errorLine && errorLine >= 1 && errorLine <= lineCount) {
      newDecorations.push({
        range: new monaco.Range(errorLine, 1, errorLine, 1),
        options: {
          isWholeLine: true,
          className: 'codetrace-current-line-error',
          glyphMarginClassName: 'codetrace-glyph-error',
        },
      });
    }

    if (speakingLine && speakingLine >= 1 && speakingLine <= lineCount) {
      newDecorations.push({
        range: new monaco.Range(speakingLine, 1, speakingLine, 1),
        options: {
          isWholeLine: true,
          className: 'codetrace-speaking-line',
          glyphMarginClassName: 'codetrace-glyph-speaking',
        },
      });
      editor.revealLineInCenterIfOutsideViewport(speakingLine);
    }

    collection.set(newDecorations);
  }, [currentLine, speakingLine, visitedLines, linkedLines, complexityHighlightLines, errorLine, source]);

  useEffect(() => {
    if (jumpTrigger && errorLine && editorRef.current) {
      editorRef.current.revealLineInCenter(errorLine);
      editorRef.current.setPosition({ lineNumber: errorLine, column: 1 });
      editorRef.current.focus();
    }
  }, [jumpTrigger, errorLine]);

  useEffect(() => {
    if (complexityJumpTrigger > 0 && complexityHighlightLines.length > 0 && editorRef.current) {
      editorRef.current.revealLineInCenterIfOutsideViewport(complexityHighlightLines[0]);
    }
  }, [complexityJumpTrigger, complexityHighlightLines]);

  return (
    <div className="h-full min-h-0 flex flex-col bg-white dark:bg-[#0D1117]">
      <Editor
        height="100%"
        language="python"
        value={source}
        onChange={(val) => onChange(val ?? '')}
        beforeMount={handleBeforeMount}
        onMount={handleMount}
        theme={theme === 'dark' ? DARK_THEME_NAME : 'vs'}
        options={{
          minimap: { enabled: false },
          fontSize: 13.5,
          lineHeight: 22,
          fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
          fontLigatures: false,
          scrollBeyondLastLine: false,
          renderLineHighlight: 'none',
          glyphMargin: true,
          lineNumbersMinChars: 3,
          padding: { top: 12, bottom: 12 },
          overviewRulerBorder: false,
          hideCursorInOverviewRuler: true,
          automaticLayout: true,
          tabSize: 4,
        }}
      />
    </div>
  );
};
