import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GamePhase, Move } from '../src/engine/types.ts';
import { formatFidgetCallout } from '../src/ui/deck.ts';
import { isFidgetPhase, mountBopApp } from '../src/main.ts';

interface AudioSpy {
  resume: ReturnType<typeof vi.fn>;
  createOscillator: ReturnType<typeof vi.fn>;
}

function installAudioContextSpy(): AudioSpy {
  const resume = vi.fn().mockResolvedValue(undefined);
  const createOscillator = vi.fn(() => ({
    type: 'sine',
    frequency: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));

  const createGain = vi.fn(() => ({
    gain: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
  }));

  const createBiquadFilter = vi.fn(() => ({
    type: 'bandpass',
    frequency: { setValueAtTime: vi.fn() },
    Q: { setValueAtTime: vi.fn() },
    connect: vi.fn(),
  }));

  const createBuffer = vi.fn((_ch: number, len: number) => ({
    getChannelData: () => new Float32Array(len),
  }));

  const createBufferSource = vi.fn(() => ({
    buffer: null,
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));

  class MockAudioContext {
    state = 'suspended';
    currentTime = 0;
    sampleRate = 44100;
    destination = {};
    resume = resume;
    createOscillator = createOscillator;
    createGain = createGain;
    createBiquadFilter = createBiquadFilter;
    createBuffer = createBuffer;
    createBufferSource = createBufferSource;
  }

  Object.defineProperty(window, 'AudioContext', {
    value: MockAudioContext,
    configurable: true,
    writable: true,
  });

  return { resume, createOscillator };
}

describe('Idle Toy-Fidget Mode', () => {
  let cleanup: (() => void) | null = null;
  let originalAudioContext: unknown;
  let originalVibrate: unknown;
  let originalSpeech: unknown;
  let originalUtterance: unknown;

  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    originalAudioContext = (window as unknown as Record<string, unknown>).AudioContext;
    originalVibrate = navigator.vibrate;
    originalSpeech = (window as unknown as Record<string, unknown>).speechSynthesis;
    originalUtterance = (window as unknown as Record<string, unknown>).SpeechSynthesisUtterance;
  });

  afterEach(() => {
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
    document.body.innerHTML = '';
    localStorage.clear();
    vi.useRealTimers();
    Object.defineProperty(window, 'AudioContext', {
      value: originalAudioContext,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'vibrate', {
      value: originalVibrate,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'speechSynthesis', {
      value: originalSpeech,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: originalUtterance,
      configurable: true,
      writable: true,
    });
  });

  it('formats fidget callouts cleanly for all 4 moves', () => {
    const cases: Array<[Move, string]> = [
      ['bop', 'TEST · BOP ●'],
      ['twist', 'TEST · TWIST ↻'],
      ['pull', 'TEST · PULL ↓'],
      ['flick', 'TEST · FLICK ↔'],
    ];

    for (const [move, expected] of cases) {
      expect(formatFidgetCallout(move)).toBe(expected);
    }
  });

  it('identifies idle as the only fidget phase', () => {
    const phases: GamePhase[] = [
      'idle',
      'watching',
      'playing',
      'attempt_failed',
      'won',
      'lost',
    ];
    expect(phases.map((p) => [p, isFidgetPhase(p)])).toEqual([
      ['idle', true],
      ['watching', false],
      ['playing', false],
      ['attempt_failed', false],
      ['won', false],
      ['lost', false],
    ]);
  });

  it('lets visitors fidget all 4 controls via click & keys in idle without starting Attempt 1 or locking Hard Mode', () => {
    const audioSpy = installAudioContextSpy();
    const vibrateSpy = vi.fn(() => true);
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrateSpy,
      configurable: true,
      writable: true,
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    cleanup = mountBopApp(container);

    const calloutEl = container.querySelector('[data-role="lcd-callout"]')!;
    const noticeEl = container.querySelector('[data-role="lcd-notice"]')!;
    const phaseEl = container.querySelector('[data-role="lcd-phase"]')!;
    const attemptEl = container.querySelector('[data-role="lcd-attempt"]')!;
    const hardSwitch = container.querySelector<HTMLButtonElement>('[data-action="hard-mode"]')!;
    const hardLock = container.querySelector<HTMLElement>('[data-role="hard-lock"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-action="primary"]')!;
    const bopBtn = container.querySelector<HTMLButtonElement>('[data-move="bop"]')!;

    // Click BOP in idle
    bopBtn.click();

    expect(audioSpy.resume).toHaveBeenCalled();
    expect(audioSpy.createOscillator).toHaveBeenCalled();
    expect(vibrateSpy).toHaveBeenCalledWith(22);
    expect(bopBtn.classList.contains('is-flashing')).toBe(true);
    expect(calloutEl.textContent).toBe('TEST · BOP ●');
    expect(calloutEl.getAttribute('data-move-tone')).toBe('bop');
    expect(noticeEl.textContent).toBe('TEST MODE · PRESS START WHEN READY');

    // Keyboard shortcuts also fidget in idle
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyA', bubbles: true, cancelable: true })
    );
    expect(calloutEl.textContent).toBe('TEST · TWIST ↻');
    expect(calloutEl.getAttribute('data-move-tone')).toBe('twist');

    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyS', bubbles: true, cancelable: true })
    );
    expect(calloutEl.textContent).toBe('TEST · PULL ↓');

    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true, cancelable: true })
    );
    expect(calloutEl.textContent).toBe('TEST · FLICK ↔');

    // Must NOT start Attempt 1, lock Hard Mode, or mutate daily localStorage
    expect(phaseEl.textContent).toBe('READY');
    expect(attemptEl.textContent).toBe('ATTEMPT 1/5');
    expect(startBtn.disabled).toBe(false);
    expect(hardSwitch.disabled).toBe(false);
    expect(hardLock.hidden).toBe(true);
    expect(localStorage.getItem('bop01:v1')).toBeNull();

    // Toggling Hard Mode still works freely after idle fidgeting
    hardSwitch.click();
    expect(hardSwitch.getAttribute('aria-checked')).toBe('true');
  });

  it('speaks move callouts during idle fidget when voiceCallouts is enabled', () => {
    installAudioContextSpy();
    const speakSpy = vi.fn();
    const cancelSpy = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      value: { speak: speakSpy, cancel: cancelSpy },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class MockUtterance {
        text: string;
        rate = 1;
        pitch = 1;
        volume = 1;
        constructor(text = '') {
          this.text = text;
        }
      },
      configurable: true,
      writable: true,
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    cleanup = mountBopApp(container);

    // Enable voice callouts in A11Y drawer
    const voiceToggle = container.querySelector<HTMLButtonElement>(
      '[data-a11y-key="voiceCallouts"]'
    )!;
    voiceToggle.click();

    const pullBtn = container.querySelector<HTMLButtonElement>('[data-move="pull"]')!;
    pullBtn.click();

    expect(cancelSpy).toHaveBeenCalled();
    expect(speakSpy).toHaveBeenCalledTimes(1);
    expect((speakSpy.mock.calls[0][0] as { text: string }).text).toBe('Pull');
  });

  it('blocks idle fidgeting while a modal is open and lets Space/Enter activate focused non-move buttons', () => {
    const audioSpy = installAudioContextSpy();

    const container = document.createElement('div');
    document.body.appendChild(container);
    cleanup = mountBopApp(container);

    const calloutEl = container.querySelector('[data-role="lcd-callout"]')!;
    const initialCallout = calloutEl.textContent;

    // Focus START DAILY and press Space -> must NOT intercept as BOP move
    const startBtn = container.querySelector<HTMLButtonElement>('[data-action="primary"]')!;
    startBtn.focus();
    const spaceOnStart = new KeyboardEvent('keydown', {
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    startBtn.dispatchEvent(spaceOnStart);
    expect(spaceOnStart.defaultPrevented).toBe(false);
    expect(audioSpy.createOscillator).not.toHaveBeenCalled();
    expect(calloutEl.textContent).toBe(initialCallout);

    // Open Help modal -> move clicks/keys must be blocked
    const helpBtn = container.querySelector<HTMLButtonElement>('[data-action="help"]')!;
    helpBtn.click();
    const bopBtn = container.querySelector<HTMLButtonElement>('[data-move="bop"]')!;
    bopBtn.click();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyA', bubbles: true, cancelable: true })
    );
    expect(audioSpy.createOscillator).not.toHaveBeenCalled();
    expect(calloutEl.textContent).toBe(initialCallout);
  });

  it('ignores move inputs while watching playback after pressing START DAILY', () => {
    vi.useFakeTimers();
    const audioSpy = installAudioContextSpy();

    const container = document.createElement('div');
    document.body.appendChild(container);
    cleanup = mountBopApp(container);

    const startBtn = container.querySelector<HTMLButtonElement>('[data-action="primary"]')!;
    startBtn.click();

    const phaseEl = container.querySelector('[data-role="lcd-phase"]')!;
    const calloutEl = container.querySelector('[data-role="lcd-callout"]')!;
    expect(phaseEl.textContent).toBe('WATCH COMBO');

    audioSpy.createOscillator.mockClear();
    const bopBtn = container.querySelector<HTMLButtonElement>('[data-move="bop"]')!;
    bopBtn.click();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyA', bubbles: true, cancelable: true })
    );

    expect(audioSpy.createOscillator).not.toHaveBeenCalled();
    expect(calloutEl.textContent).toBe('GET READY...');
  });

  it('clears the fidget notice when starting Attempt 1 and ignores moves in attempt_failed', () => {
    vi.useFakeTimers();
    const audioSpy = installAudioContextSpy();

    const container = document.createElement('div');
    document.body.appendChild(container);
    cleanup = mountBopApp(container);

    const bopBtn = container.querySelector<HTMLButtonElement>('[data-move="bop"]')!;
    const twistBtn = container.querySelector<HTMLButtonElement>('[data-move="twist"]')!;
    const startBtn = container.querySelector<HTMLButtonElement>('[data-action="primary"]')!;
    const noticeEl = container.querySelector('[data-role="lcd-notice"]')!;
    const phaseEl = container.querySelector('[data-role="lcd-phase"]')!;
    const calloutEl = container.querySelector('[data-role="lcd-callout"]')!;

    // Fidget first, then press START DAILY
    bopBtn.click();
    expect(noticeEl.textContent).toBe('TEST MODE · PRESS START WHEN READY');

    startBtn.click();
    expect(noticeEl.textContent).toBe('MEMORISE ALL 10 MOVES');

    // Finish playback (lead-in 220 + 9*620 + 400 + 140 = 6340ms)
    vi.advanceTimersByTime(6500);
    expect(phaseEl.textContent).toBe('YOUR TURN');

    // Trigger attempt_failed by advancing timers? Normal mode has no timer, so force wrong move
    // Pick a move guaranteed not to match step 0 by reading the first playback call or trying twist/bop:
    // Actually we can determine the expected first move or simply click twist then bop if needed,
    // or inspect daily sequence via formatLocalDate + generateDailySequence!
    // Let's keep this test self-contained without hardcoding date: try bop; if still playing, keep failing with opposite moves.
    let guard = 0;
    while (phaseEl.textContent === 'YOUR TURN' && guard < 12) {
      vi.advanceTimersByTime(100);
      const targetBtn = guard % 2 === 0 ? bopBtn : twistBtn;
      targetBtn.click();
      guard += 1;
    }

    // Either we hit attempt_failed (likely on first or second move) or cleared all 10 (won)
    expect(['MISSED', 'CLEARED']).toContain(phaseEl.textContent);
    const settledCallout = calloutEl.textContent;
    audioSpy.createOscillator.mockClear();

    vi.advanceTimersByTime(100);
    bopBtn.click();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyA', bubbles: true, cancelable: true })
    );

    expect(audioSpy.createOscillator).not.toHaveBeenCalled();
    expect(calloutEl.textContent).toBe(settledCallout);
  });
});
