import type { A11ySettings, Move } from '../engine/types.ts';
import { createDefaultA11y } from '../storage/store.ts';

export interface SpeechSynthesisLike {
  cancel(): void;
  speak(utterance: unknown): void;
}

export interface A11yFeedback {
  speakMove(move: Move): void;
  speakStatus(text: string): void;
  stopSpeech(): void;
  vibrateMove(move: Move): void;
  vibrateError(): void;
  vibrateWin(): void;
  setSettings(settings: A11ySettings): void;
}

export interface A11yFeedbackOptions {
  settings?: A11ySettings;
  speech?: SpeechSynthesisLike | null;
  createUtterance?: (text: string) => unknown;
  vibrate?: ((pattern: number | number[]) => boolean | void) | null;
}

const MOVE_SPEECH_LABELS: Record<Move, string> = {
  bop: 'Bop',
  twist: 'Twist',
  pull: 'Pull',
  flick: 'Flick',
};

const MOVE_HAPTIC_PATTERNS: Record<Move, number | number[]> = {
  bop: 22,
  twist: [15, 25, 15],
  pull: 35,
  flick: 12,
};

const ERROR_HAPTIC_PATTERN: number[] = [40, 35, 60];
const WIN_HAPTIC_PATTERN: number[] = [25, 30, 25, 30, 50];

function cloneSettings(settings: A11ySettings): A11ySettings {
  return {
    voiceCallouts: settings.voiceCallouts,
    highContrast: settings.highContrast,
    slowPlayback: settings.slowPlayback,
    reducedMotion: settings.reducedMotion,
    haptics: settings.haptics,
  };
}

function resolveDefaultSpeech(): SpeechSynthesisLike | null {
  try {
    const scope = globalThis as unknown as {
      speechSynthesis?: SpeechSynthesisLike;
      window?: { speechSynthesis?: SpeechSynthesisLike };
    };
    const candidate = scope.speechSynthesis ?? scope.window?.speechSynthesis;
    if (
      candidate &&
      typeof candidate.cancel === 'function' &&
      typeof candidate.speak === 'function'
    ) {
      return candidate;
    }
  } catch {
    // Ignore restricted environment access.
  }
  return null;
}

function defaultCreateUtterance(text: string): unknown {
  try {
    const scope = globalThis as unknown as {
      SpeechSynthesisUtterance?: new (text?: string) => SpeechSynthesisUtterance;
      window?: {
        SpeechSynthesisUtterance?: new (text?: string) => SpeechSynthesisUtterance;
      };
    };
    const Ctor =
      scope.SpeechSynthesisUtterance ?? scope.window?.SpeechSynthesisUtterance;
    if (!Ctor) {
      return null;
    }
    const utterance = new Ctor(text);
    utterance.rate = 1.08;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;
    return utterance;
  } catch {
    return null;
  }
}

function resolveDefaultVibrate():
  | ((pattern: number | number[]) => boolean | void)
  | null {
  try {
    const nav = globalThis.navigator;
    if (nav && typeof nav.vibrate === 'function') {
      return nav.vibrate.bind(nav);
    }
  } catch {
    // Ignore restricted environment access.
  }
  return null;
}

/**
 * Creates a zero-dependency accessibility feedback controller for Web Speech API
 * voice callouts and Vibration API tactile haptics.
 */
export function createA11yFeedback(
  options?: A11yFeedbackOptions
): A11yFeedback {
  let settings = options?.settings
    ? cloneSettings(options.settings)
    : createDefaultA11y(false);

  const speech =
    options?.speech !== undefined ? options.speech : resolveDefaultSpeech();
  const createUtterance = options?.createUtterance ?? defaultCreateUtterance;
  const vibrate =
    options?.vibrate !== undefined ? options.vibrate : resolveDefaultVibrate();

  function speakText(text: string): void {
    if (!settings.voiceCallouts || !speech) {
      return;
    }
    const trimmed = text.trim();
    if (trimmed.length === 0) {
      return;
    }
    try {
      speech.cancel();
      const utterance = createUtterance(trimmed);
      if (utterance !== null && utterance !== undefined) {
        speech.speak(utterance);
      }
    } catch {
      // Never throw if speech synthesis is blocked or unsupported.
    }
  }

  function runHaptic(pattern: number | number[]): void {
    if (!settings.haptics || !vibrate) {
      return;
    }
    try {
      vibrate(pattern);
    } catch {
      // Never throw if vibration is blocked or unsupported.
    }
  }

  return {
    speakMove(move: Move): void {
      speakText(MOVE_SPEECH_LABELS[move]);
    },

    speakStatus(text: string): void {
      speakText(text);
    },

    stopSpeech(): void {
      if (!speech) {
        return;
      }
      try {
        speech.cancel();
      } catch {
        // Ignore cancellation errors.
      }
    },

    vibrateMove(move: Move): void {
      runHaptic(MOVE_HAPTIC_PATTERNS[move]);
    },

    vibrateError(): void {
      runHaptic(ERROR_HAPTIC_PATTERN);
    },

    vibrateWin(): void {
      runHaptic(WIN_HAPTIC_PATTERN);
    },

    setSettings(next: A11ySettings): void {
      settings = cloneSettings(next);
    },
  };
}
