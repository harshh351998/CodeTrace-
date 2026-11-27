import { useSyncExternalStore } from 'react';
import { BrowserSpeechProvider, SpeechProvider } from './speechProvider';
import type { SpokenCodeLine } from './stepNarrator';

export type SpeechSourceId = 'step' | 'code' | 'complexity';
export type SpeechPlayState = 'idle' | 'speaking' | 'paused';

export interface SpeechSettings {
  voiceURI: string;
  rate: number;
  pitch: number;
  includeComments: boolean;
}

export interface SpeechStatus {
  supported: boolean;
  providerId: string;
  activeSource: SpeechSourceId | null;
  playState: SpeechPlayState;
  speakingLine: number | null;
  unavailableNotice: string | null;
}

const LS_SPEECH_SETTINGS = 'codetrace.speech.settings';

const DEFAULT_SETTINGS: SpeechSettings = {
  voiceURI: '',
  rate: 0.95,
  pitch: 1,
  includeComments: false,
};

function loadSettings(): SpeechSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SETTINGS };
  try {
    const raw = localStorage.getItem(LS_SPEECH_SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SpeechSettings>;
    return {
      voiceURI: typeof parsed.voiceURI === 'string' ? parsed.voiceURI : '',
      rate:
        typeof parsed.rate === 'number' && parsed.rate >= 0.5 && parsed.rate <= 2
          ? parsed.rate
          : DEFAULT_SETTINGS.rate,
      pitch:
        typeof parsed.pitch === 'number' && parsed.pitch >= 0.5 && parsed.pitch <= 2
          ? parsed.pitch
          : DEFAULT_SETTINGS.pitch,
      includeComments:
        typeof parsed.includeComments === 'boolean'
          ? parsed.includeComments
          : DEFAULT_SETTINGS.includeComments,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(next: SpeechSettings): void {
  try {
    localStorage.setItem(LS_SPEECH_SETTINGS, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
}

let activeProvider: SpeechProvider = new BrowserSpeechProvider();
let currentSettings: SpeechSettings = loadSettings();
let currentVoices: SpeechSynthesisVoice[] = [];
let currentStatus: SpeechStatus = {
  supported: activeProvider.isSupported(),
  providerId: activeProvider.id,
  activeSource: null,
  playState: 'idle',
  speakingLine: null,
  unavailableNotice: null,
};

let runToken = 0;
let unsubscribeVoices: (() => void) | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((fn) => fn());
}

function refreshVoices(): void {
  if (!activeProvider.isSupported()) {
    currentVoices = [];
    return;
  }
  const voices = activeProvider.getVoices();
  if (voices.length > 0 || currentVoices.length === 0) {
    currentVoices = voices;
    notify();
  }
}

function bindProviderVoices(): void {
  if (unsubscribeVoices) {
    unsubscribeVoices();
    unsubscribeVoices = null;
  }
  if (typeof window !== 'undefined' && activeProvider.isSupported()) {
    refreshVoices();
    if (activeProvider.subscribeVoices) {
      unsubscribeVoices = activeProvider.subscribeVoices(refreshVoices);
    }
  }
}

bindProviderVoices();

function setStatus(patch: Partial<SpeechStatus>): void {
  currentStatus = { ...currentStatus, ...patch };
  notify();
}

export const speechService = {
  setProvider(provider: SpeechProvider): void {
    this.stop();
    activeProvider = provider;
    bindProviderVoices();
    setStatus({
      supported: activeProvider.isSupported(),
      providerId: activeProvider.id,
      unavailableNotice: null,
    });
  },

  getProvider(): SpeechProvider {
    return activeProvider;
  },

  isSupported(): boolean {
    return activeProvider.isSupported();
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getStatus(): SpeechStatus {
    return currentStatus;
  },

  getSettings(): SpeechSettings {
    return currentSettings;
  },

  getVoices(): SpeechSynthesisVoice[] {
    return currentVoices;
  },

  updateSettings(patch: Partial<SpeechSettings>): void {
    currentSettings = { ...currentSettings, ...patch };
    saveSettings(currentSettings);
    notify();
  },

  clearNotice(): void {
    if (currentStatus.unavailableNotice !== null) {
      setStatus({ unavailableNotice: null });
    }
  },

  stop(): void {
    runToken += 1;
    activeProvider.cancel();
    setStatus({
      activeSource: null,
      playState: 'idle',
      speakingLine: null,
    });
  },

  stopSource(sourceId: SpeechSourceId): void {
    if (currentStatus.activeSource === sourceId) {
      this.stop();
    }
  },

  pause(): void {
    if (!activeProvider.isSupported() || currentStatus.playState !== 'speaking') return;
    activeProvider.pause();
    setStatus({ playState: 'paused' });
  },

  resume(): void {
    if (!activeProvider.isSupported() || currentStatus.playState !== 'paused') return;
    activeProvider.resume();
    setStatus({ playState: 'speaking' });
  },

  speakText(sourceId: SpeechSourceId, text: string): boolean {
    if (!activeProvider.isSupported()) {
      setStatus({
        supported: false,
        activeSource: null,
        playState: 'idle',
        speakingLine: null,
        unavailableNotice: 'Read Aloud is not available in this browser.',
      });
      return false;
    }

    const cleaned = text.trim();
    if (!cleaned) return false;

    this.stop();
    const myToken = ++runToken;

    setStatus({
      supported: true,
      activeSource: sourceId,
      playState: 'speaking',
      speakingLine: null,
      unavailableNotice: null,
    });

    activeProvider.speak(
      cleaned,
      {
        voiceURI: currentSettings.voiceURI,
        rate: currentSettings.rate,
        pitch: currentSettings.pitch,
      },
      {
        onEnd: () => {
          if (runToken !== myToken) return;
          setStatus({
            activeSource: null,
            playState: 'idle',
            speakingLine: null,
          });
        },
        onError: () => {
          if (runToken !== myToken) return;
          setStatus({
            activeSource: null,
            playState: 'idle',
            speakingLine: null,
          });
        },
      }
    );

    return true;
  },

  speakCodeLines(lines: SpokenCodeLine[]): boolean {
    if (!activeProvider.isSupported()) {
      setStatus({
        supported: false,
        activeSource: null,
        playState: 'idle',
        speakingLine: null,
        unavailableNotice: 'Read Aloud is not available in this browser.',
      });
      return false;
    }

    if (lines.length === 0) return false;

    this.stop();
    const myToken = ++runToken;

    const speakAt = (idx: number) => {
      if (runToken !== myToken) return;
      if (idx >= lines.length) {
        setStatus({
          activeSource: null,
          playState: 'idle',
          speakingLine: null,
        });
        return;
      }

      const item = lines[idx];
      setStatus({
        supported: true,
        activeSource: 'code',
        playState: 'speaking',
        speakingLine: item.lineNumber,
        unavailableNotice: null,
      });

      activeProvider.speak(
        item.text,
        {
          voiceURI: currentSettings.voiceURI,
          rate: currentSettings.rate,
          pitch: currentSettings.pitch,
        },
        {
          onEnd: () => {
            if (runToken !== myToken) return;
            speakAt(idx + 1);
          },
          onError: () => {
            if (runToken !== myToken) return;
            setStatus({
              activeSource: null,
              playState: 'idle',
              speakingLine: null,
            });
          },
        }
      );
    };

    speakAt(0);
    return true;
  },
};

export function useSpeechStatus(): SpeechStatus {
  return useSyncExternalStore(
    (cb) => speechService.subscribe(cb),
    () => speechService.getStatus(),
    () => currentStatus
  );
}

export function useSpeechSettings(): SpeechSettings {
  return useSyncExternalStore(
    (cb) => speechService.subscribe(cb),
    () => speechService.getSettings(),
    () => currentSettings
  );
}

export function useSpeechVoices(): SpeechSynthesisVoice[] {
  return useSyncExternalStore(
    (cb) => speechService.subscribe(cb),
    () => speechService.getVoices(),
    () => currentVoices
  );
}
