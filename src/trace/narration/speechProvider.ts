export interface SpeechSpeakOptions {
  voiceURI?: string;
  rate: number;
  pitch: number;
}

export interface SpeechUtteranceCallbacks {
  onEnd?: () => void;
  onError?: () => void;
}

export interface SpeechProvider {
  readonly id: string;
  readonly name: string;
  isSupported(): boolean;
  getVoices(): SpeechSynthesisVoice[];
  subscribeVoices?(cb: () => void): () => void;
  speak(
    text: string,
    options: SpeechSpeakOptions,
    callbacks?: SpeechUtteranceCallbacks
  ): void;
  pause(): void;
  resume(): void;
  cancel(): void;
}

/**
 * Scores available browser voices so CodeTrace picks a natural,
 * conversational English voice by default rather than a robotic fallback.
 */
export function scoreSpeechVoice(voice: SpeechSynthesisVoice): number {
  let score = 0;
  const name = voice.name.toLowerCase();
  const lang = voice.lang.toLowerCase();

  // Language preference: English (US/UK/AU/IN/CA)
  if (lang === 'en-us' || lang === 'en-gb') score += 45;
  else if (lang.startsWith('en-')) score += 35;
  else if (lang.startsWith('en')) score += 25;
  else score -= 100;

  // High-quality natural / neural / conversational voices
  if (name.includes('natural')) score += 50;
  if (name.includes('online')) score += 20;
  if (name.includes('neural')) score += 40;
  if (name.includes('google us english') || name.includes('google uk english')) score += 38;
  if (
    /\b(aria|jenny|guy|samantha|ava|allison|daniel|serena|karen|moira|tessa|oliver)\b/.test(name)
  ) {
    score += 28;
  }
  if (name.includes('enhanced') || name.includes('premium')) score += 24;
  if (voice.default) score += 8;

  // Deprioritize robotic / legacy compact voices
  if (name.includes('espeak') || name.includes('compact') || name.includes('fred')) {
    score -= 40;
  }

  return score;
}

export function selectPreferredVoice(
  voices: SpeechSynthesisVoice[],
  preferredVoiceURI?: string
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  if (preferredVoiceURI) {
    const exact = voices.find((v) => v.voiceURI === preferredVoiceURI);
    if (exact) return exact;
  }

  const ranked = [...voices].sort((a, b) => scoreSpeechVoice(b) - scoreSpeechVoice(a));
  return ranked[0] ?? null;
}

export class BrowserSpeechProvider implements SpeechProvider {
  readonly id = 'browser-speech-synthesis';
  readonly name = 'Browser SpeechSynthesis';

  isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  getVoices(): SpeechSynthesisVoice[] {
    if (!this.isSupported()) return [];
    try {
      const voices = window.speechSynthesis.getVoices();
      return [...voices].sort((a, b) => scoreSpeechVoice(b) - scoreSpeechVoice(a));
    } catch {
      return [];
    }
  }

  subscribeVoices(cb: () => void): () => void {
    if (!this.isSupported()) return () => {};
    const synth = window.speechSynthesis;
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', cb);
      return () => synth.removeEventListener('voiceschanged', cb);
    }
    synth.onvoiceschanged = cb;
    return () => {
      if (synth.onvoiceschanged === cb) {
        synth.onvoiceschanged = null;
      }
    };
  }

  speak(
    text: string,
    options: SpeechSpeakOptions,
    callbacks?: SpeechUtteranceCallbacks
  ): void {
    if (!this.isSupported()) return;
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);

    const voice = selectPreferredVoice(this.getVoices(), options.voiceURI);
    if (voice) {
      utterance.voice = voice;
    }

    utterance.rate = options.rate;
    utterance.pitch = options.pitch;
    utterance.onend = () => callbacks?.onEnd?.();
    utterance.onerror = () => callbacks?.onError?.();

    synth.speak(utterance);
  }

  pause(): void {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.pause();
    } catch {
      // ignore
    }
  }

  resume(): void {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.resume();
    } catch {
      // ignore
    }
  }

  cancel(): void {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/**
 * Architectural extension point for plugging in a future neural TTS provider
 * without rewriting CodeTrace's educational explanation logic.
 */
export class FutureNaturalTTSProvider implements SpeechProvider {
  readonly id = 'future-natural-tts';
  readonly name = 'Future Natural TTS';

  isSupported(): boolean {
    return false;
  }

  getVoices(): SpeechSynthesisVoice[] {
    return [];
  }

  speak(): void {
    // Reserved for future neural TTS integration
  }

  pause(): void {
    // Reserved
  }

  resume(): void {
    // Reserved
  }

  cancel(): void {
    // Reserved
  }
}
