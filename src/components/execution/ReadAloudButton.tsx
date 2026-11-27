import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, SlidersHorizontal, Square, Volume2 } from 'lucide-react';
import { ActionTooltip } from '../ui/ActionTooltip';
import {
  speechService,
  SpeechSourceId,
  useSpeechSettings,
  useSpeechStatus,
  useSpeechVoices,
} from '../../trace/narration/speechService';

interface ReadAloudButtonProps {
  narrationText: string;
  sourceId?: SpeechSourceId;
  idleLabel?: string;
  tooltip?: string;
  readAriaLabel?: string;
  compact?: boolean;
  onStart?: () => void;
}

export const ReadAloudButton: React.FC<ReadAloudButtonProps> = ({
  narrationText,
  sourceId = 'step',
  idleLabel = 'Read Aloud',
  tooltip = 'Read current step aloud',
  readAriaLabel = 'Read current step aloud',
  compact = false,
  onStart,
}) => {
  const status = useSpeechStatus();
  const isThisSourceActive = status.activeSource === sourceId && status.playState !== 'idle';

  const handleRead = () => {
    if (onStart) {
      onStart();
      return;
    }
    speechService.speakText(sourceId, narrationText);
  };

  const handlePauseResume = () => {
    if (status.playState === 'speaking') {
      speechService.pause();
    } else if (status.playState === 'paused') {
      speechService.resume();
    }
  };

  const handleStop = () => {
    speechService.stop();
  };

  if (!narrationText && !onStart) {
    return null;
  }

  if (!status.supported) {
    return (
      <div className="inline-flex items-center gap-1.5 shrink-0">
        <ActionTooltip label="Read Aloud is not available in this browser.">
          <button
            type="button"
            onClick={() => speechService.speakText(sourceId, narrationText || 'unavailable')}
            aria-label={readAriaLabel}
            className={`inline-flex items-center gap-1 ${
              compact ? 'px-1.5 py-1' : 'px-2 py-0.5'
            } text-[11px] font-medium text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-800 rounded whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600`}
          >
            <Volume2 className="w-3 h-3" />
            {!compact && <span>{idleLabel}</span>}
          </button>
        </ActionTooltip>
        {status.unavailableNotice && (
          <span role="status" className="text-[11px] text-amber-700 dark:text-amber-400 whitespace-nowrap">
            {status.unavailableNotice}
          </span>
        )}
      </div>
    );
  }

  if (!isThisSourceActive) {
    return (
      <ActionTooltip label={tooltip}>
        <button
          type="button"
          onClick={handleRead}
          aria-label={readAriaLabel}
          className={`inline-flex items-center gap-1 ${
            compact ? 'px-2 py-1 text-xs' : 'px-2 py-0.5 text-[11px]'
          } font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A2233] border border-slate-200 dark:border-slate-700 rounded transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600`}
        >
          <Volume2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
          <span>{idleLabel}</span>
        </button>
      </ActionTooltip>
    );
  }

  return (
    <div
      role="group"
      aria-label="Narration playback controls"
      className="inline-flex items-center gap-0.5 bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 rounded px-1 py-0.5 shrink-0"
    >
      <Volume2 className="w-3 h-3 text-sky-600 dark:text-sky-400 mx-0.5 shrink-0" />
      <ActionTooltip label={status.playState === 'speaking' ? 'Pause narration' : 'Resume narration'}>
        <button
          type="button"
          onClick={handlePauseResume}
          aria-label={status.playState === 'speaking' ? 'Pause narration' : 'Resume narration'}
          className="p-0.5 text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          {status.playState === 'speaking' ? (
            <Pause className="w-3 h-3" />
          ) : (
            <Play className="w-3 h-3" />
          )}
        </button>
      </ActionTooltip>
      <ActionTooltip label="Stop narration">
        <button
          type="button"
          onClick={handleStop}
          aria-label="Stop narration"
          className="p-0.5 text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        >
          <Square className="w-3 h-3" />
        </button>
      </ActionTooltip>
    </div>
  );
};

export const SpeechSettingsPopover: React.FC<{ align?: 'left' | 'right' }> = ({
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const status = useSpeechStatus();
  const settings = useSpeechSettings();
  const voices = useSpeechVoices();

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  if (!status.supported) {
    return null;
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <ActionTooltip label="Speech settings">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label="Speech settings"
          aria-expanded={open}
          className={`p-1 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 ${
            open
              ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A2233]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>
      </ActionTooltip>

      {open && (
        <div
          className={`absolute ${
            align === 'right' ? 'right-0' : 'left-0'
          } top-full mt-1.5 w-64 p-3 bg-white dark:bg-[#131A26] border border-slate-200 dark:border-slate-700 rounded-md shadow-md z-40 text-xs space-y-3`}
        >
          <div className="flex items-center justify-between pb-1.5 border-b border-slate-100 dark:border-slate-800">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Speech Settings
            </span>
            <button
              type="button"
              onClick={() =>
                speechService.updateSettings({
                  voiceURI: '',
                  rate: 0.95,
                  pitch: 1,
                  includeComments: false,
                })
              }
              className="text-[11px] text-sky-700 dark:text-sky-400 hover:underline"
            >
              Reset
            </button>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="codetrace-speech-voice"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400"
            >
              Voice
            </label>
            <select
              id="codetrace-speech-voice"
              value={settings.voiceURI}
              onChange={(e) => speechService.updateSettings({ voiceURI: e.target.value })}
              className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-[#0D1117] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
            >
              <option value="">Auto (Best Natural English)</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label
                htmlFor="codetrace-speech-rate"
                className="font-medium text-slate-500 dark:text-slate-400"
              >
                Speed
              </label>
              <span className="font-mono-code text-slate-700 dark:text-slate-200 tabular-nums">
                {settings.rate.toFixed(2)}x
              </span>
            </div>
            <input
              id="codetrace-speech-rate"
              type="range"
              min="0.6"
              max="1.6"
              step="0.05"
              value={settings.rate}
              onChange={(e) => speechService.updateSettings({ rate: Number(e.target.value) })}
              className="w-full accent-sky-600"
            />
            <div className="flex items-center gap-1 pt-0.5">
              {[0.75, 0.95, 1.15, 1.35].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => speechService.updateSettings({ rate: preset })}
                  className={`flex-1 py-0.5 text-[11px] rounded tabular-nums border transition-colors ${
                    Math.abs(settings.rate - preset) < 0.03
                      ? 'bg-sky-50 dark:bg-sky-950/60 border-sky-300 dark:border-sky-700 text-sky-800 dark:text-sky-300 font-medium'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#1A2233]'
                  }`}
                >
                  {preset}x
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label
                htmlFor="codetrace-speech-pitch"
                className="font-medium text-slate-500 dark:text-slate-400"
              >
                Pitch
              </label>
              <span className="font-mono-code text-slate-700 dark:text-slate-200 tabular-nums">
                {settings.pitch.toFixed(2)}
              </span>
            </div>
            <input
              id="codetrace-speech-pitch"
              type="range"
              min="0.7"
              max="1.3"
              step="0.05"
              value={settings.pitch}
              onChange={(e) => speechService.updateSettings({ pitch: Number(e.target.value) })}
              className="w-full accent-sky-600"
            />
          </div>

          <label className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 cursor-pointer">
            <span className="text-[11px] text-slate-700 dark:text-slate-300">
              Include comments in Read Code
            </span>
            <input
              type="checkbox"
              checked={settings.includeComments}
              onChange={(e) => speechService.updateSettings({ includeComments: e.target.checked })}
              className="accent-sky-600 rounded"
            />
          </label>
        </div>
      )}
    </div>
  );
};
