import { useCallback, useEffect, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { AppPage, TopNav } from './components/layout/TopNav';
import { Playground } from './components/Playground';
import { AboutPage } from './components/about/AboutPage';
import { ExecutionStatus } from './trace/models/trace';

export type ThemeMode = 'light' | 'dark';

const LS_THEME_KEY = 'codetrace.theme';

function readStoredTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(LS_THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore storage failures
  }
  return 'light';
}

export default function App() {
  const [activePage, setActivePage] = useState<AppPage>('playground');
  const [status, setStatus] = useState<ExecutionStatus>('Ready');
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  const runHandlerRef = useRef<() => void>(() => {});

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(LS_THEME_KEY, theme);
    } catch {
      // ignore storage failures
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const registerRunHandler = useCallback((fn: () => void) => {
    runHandlerRef.current = fn;
  }, []);

  return (
    <Tooltip.Provider delayDuration={250}>
      <div className="h-dvh w-full min-w-0 overflow-hidden flex flex-col bg-[#F8FAFC] dark:bg-[#090D16] text-slate-900 dark:text-slate-100">
        <TopNav
          activePage={activePage}
          onSelectPage={setActivePage}
          status={status}
          theme={theme}
          onToggleTheme={toggleTheme}
          onRun={() => runHandlerRef.current()}
        />
        {activePage === 'playground' ? (
          <Playground
            status={status}
            theme={theme}
            onStatusChange={setStatus}
            registerRunHandler={registerRunHandler}
          />
        ) : (
          <AboutPage onBackToPlayground={() => setActivePage('playground')} />
        )}
      </div>
    </Tooltip.Provider>
  );
}
