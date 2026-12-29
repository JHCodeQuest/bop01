import type { Move } from '../engine/types.ts';

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): void;
  exponentialRampToValueAtTime(value: number, endTime: number): void;
  linearRampToValueAtTime(value: number, endTime: number): void;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): AudioNodeLike | void;
  disconnect?(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  gain: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterType;
  frequency: AudioParamLike;
  Q?: AudioParamLike;
}

export interface AudioBufferLike {
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: AudioContextState | string;
  readonly destination: AudioNodeLike;
  resume(): Promise<void> | void;
  createOscillator(): OscillatorNodeLike;
  createGain(): GainNodeLike;
  createBiquadFilter?(): BiquadFilterNodeLike;
  createBuffer?(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource?(): AudioBufferSourceNodeLike;
}

export interface PocketSynthOptions {
  createContext?: () => AudioContextLike | null;
  muted?: boolean;
}

export interface PocketSynth {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  playMove(move: Move): void;
  playError(): void;
  playWin(): void;
  playTick(): void;
}

const MIN_GAIN = 0.0001;
const MAX_SAFE_GAIN = 0.35;
const WIN_ARPEGGIO_HZ = [523.25, 659.25, 783.99, 1046.5] as const;

type AudioContextConstructor = new () => AudioContextLike;

function defaultCreateContext(): AudioContextLike | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
    window?: {
      AudioContext?: AudioContextConstructor;
      webkitAudioContext?: AudioContextConstructor;
    };
  };
  const Ctor =
    scope.AudioContext ??
    scope.webkitAudioContext ??
    scope.window?.AudioContext ??
    scope.window?.webkitAudioContext;
  if (!Ctor) {
    return null;
  }
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function createEnvelope(
  ctx: AudioContextLike,
  peak: number,
  startTime: number,
  duration: number,
  attackSec = 0.005
): GainNodeLike {
  const safePeak = Math.min(Math.max(peak, MIN_GAIN), MAX_SAFE_GAIN);
  const attackEnd = Math.min(startTime + attackSec, startTime + duration * 0.45);
  const endTime = startTime + duration;

  const gainNode = ctx.createGain();
  gainNode.gain.value = MIN_GAIN;
  gainNode.gain.setValueAtTime(MIN_GAIN, startTime);
  gainNode.gain.linearRampToValueAtTime(safePeak, attackEnd);
  gainNode.gain.exponentialRampToValueAtTime(MIN_GAIN, endTime);
  gainNode.connect(ctx.destination);
  return gainNode;
}

interface ToneSpec {
  type: OscillatorType;
  startFreq: number;
  endFreq?: number;
  startTime: number;
  duration: number;
  peakGain: number;
  attackSec?: number;
  freqRamp?: 'exponential' | 'linear';
  filter?: {
    type: BiquadFilterType;
    frequency: number;
    q?: number;
  };
}

function scheduleTone(ctx: AudioContextLike, spec: ToneSpec): void {
  const endTime = spec.startTime + spec.duration;
  const osc = ctx.createOscillator();
  osc.type = spec.type;
  osc.frequency.setValueAtTime(spec.startFreq, spec.startTime);

  if (spec.endFreq !== undefined && spec.endFreq !== spec.startFreq) {
    if (spec.freqRamp === 'linear') {
      osc.frequency.linearRampToValueAtTime(spec.endFreq, endTime);
    } else {
      osc.frequency.exponentialRampToValueAtTime(spec.endFreq, endTime);
    }
  }

  const gainNode = createEnvelope(
    ctx,
    spec.peakGain,
    spec.startTime,
    spec.duration,
    spec.attackSec
  );

  if (spec.filter && ctx.createBiquadFilter) {
    const filter = ctx.createBiquadFilter();
    filter.type = spec.filter.type;
    filter.frequency.setValueAtTime(spec.filter.frequency, spec.startTime);
    if (spec.filter.q !== undefined && filter.Q) {
      filter.Q.setValueAtTime(spec.filter.q, spec.startTime);
    }
    osc.connect(filter);
    filter.connect(gainNode);
  } else {
    osc.connect(gainNode);
  }

  osc.start(spec.startTime);
  osc.stop(endTime);
}

function scheduleNoiseBurst(
  ctx: AudioContextLike,
  startTime: number,
  duration: number,
  peakGain: number,
  highpassHz: number
): void {
  if (!ctx.createBuffer || !ctx.createBufferSource) {
    return;
  }

  const sampleRate = ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    channel[i] = Math.random() * 2 - 1;
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const gainNode = createEnvelope(ctx, peakGain, startTime, duration, 0.002);

  if (ctx.createBiquadFilter) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(highpassHz, startTime);
    source.connect(filter);
    filter.connect(gainNode);
  } else {
    source.connect(gainNode);
  }

  source.start(startTime);
  source.stop(startTime + duration);
}

function resumeIfSuspended(ctx: AudioContextLike): void {
  if (ctx.state !== 'suspended') {
    return;
  }
  try {
    const result = ctx.resume();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      (result as Promise<void>).catch(() => {});
    }
  } catch {
    // Ignore synchronous resume failures on locked audio contexts.
  }
}

export function createSynth(options?: PocketSynthOptions): PocketSynth {
  const createContext = options?.createContext ?? defaultCreateContext;
  let muted = options?.muted ?? false;
  let ctx: AudioContextLike | null = null;

  function ensureReadyContext(): AudioContextLike | null {
    if (!ctx) {
      try {
        ctx = createContext();
      } catch {
        ctx = null;
      }
    }
    if (!ctx) {
      return null;
    }
    resumeIfSuspended(ctx);
    return ctx;
  }

  function playBop(activeCtx: AudioContextLike, t0: number): void {
    scheduleTone(activeCtx, {
      type: 'sine',
      startFreq: 180,
      endFreq: 65,
      startTime: t0,
      duration: 0.14,
      peakGain: 0.34,
      attackSec: 0.004,
    });
    scheduleTone(activeCtx, {
      type: 'triangle',
      startFreq: 900,
      endFreq: 240,
      startTime: t0,
      duration: 0.028,
      peakGain: 0.14,
      attackSec: 0.002,
    });
  }

  function playTwist(activeCtx: AudioContextLike, t0: number): void {
    scheduleTone(activeCtx, {
      type: 'square',
      startFreq: 320,
      endFreq: 560,
      startTime: t0,
      duration: 0.055,
      peakGain: 0.16,
      attackSec: 0.004,
      filter: { type: 'bandpass', frequency: 1350, q: 2.5 },
    });
    scheduleTone(activeCtx, {
      type: 'square',
      startFreq: 560,
      endFreq: 440,
      startTime: t0 + 0.065,
      duration: 0.065,
      peakGain: 0.18,
      attackSec: 0.004,
      filter: { type: 'bandpass', frequency: 1500, q: 2.5 },
    });
  }

  function playPull(activeCtx: AudioContextLike, t0: number): void {
    scheduleTone(activeCtx, {
      type: 'triangle',
      startFreq: 240,
      endFreq: 520,
      startTime: t0,
      duration: 0.18,
      peakGain: 0.28,
      attackSec: 0.014,
    });
  }

  function playFlick(activeCtx: AudioContextLike, t0: number): void {
    scheduleTone(activeCtx, {
      type: 'sine',
      startFreq: 1200,
      endFreq: 980,
      startTime: t0,
      duration: 0.075,
      peakGain: 0.22,
      attackSec: 0.002,
    });
    scheduleNoiseBurst(activeCtx, t0, 0.032, 0.16, 2400);
  }

  return {
    unlock(): void {
      ensureReadyContext();
    },

    setMuted(nextMuted: boolean): void {
      muted = nextMuted;
    },

    isMuted(): boolean {
      return muted;
    },

    playMove(move: Move): void {
      if (muted) {
        return;
      }
      const activeCtx = ensureReadyContext();
      if (!activeCtx) {
        return;
      }
      const t0 = activeCtx.currentTime;
      switch (move) {
        case 'bop':
          playBop(activeCtx, t0);
          break;
        case 'twist':
          playTwist(activeCtx, t0);
          break;
        case 'pull':
          playPull(activeCtx, t0);
          break;
        case 'flick':
          playFlick(activeCtx, t0);
          break;
      }
    },

    playError(): void {
      if (muted) {
        return;
      }
      const activeCtx = ensureReadyContext();
      if (!activeCtx) {
        return;
      }
      scheduleTone(activeCtx, {
        type: 'sawtooth',
        startFreq: 150,
        endFreq: 95,
        startTime: activeCtx.currentTime,
        duration: 0.24,
        peakGain: 0.26,
        attackSec: 0.008,
        filter: { type: 'lowpass', frequency: 700, q: 1.2 },
      });
    },

    playWin(): void {
      if (muted) {
        return;
      }
      const activeCtx = ensureReadyContext();
      if (!activeCtx) {
        return;
      }
      const t0 = activeCtx.currentTime;
      WIN_ARPEGGIO_HZ.forEach((freq, index) => {
        const isLast = index === WIN_ARPEGGIO_HZ.length - 1;
        scheduleTone(activeCtx, {
          type: 'triangle',
          startFreq: freq,
          startTime: t0 + index * 0.085,
          duration: isLast ? 0.24 : 0.14,
          peakGain: 0.24,
          attackSec: 0.006,
        });
      });
    },

    playTick(): void {
      if (muted) {
        return;
      }
      const activeCtx = ensureReadyContext();
      if (!activeCtx) {
        return;
      }
      scheduleTone(activeCtx, {
        type: 'sine',
        startFreq: 1600,
        startTime: activeCtx.currentTime,
        duration: 0.035,
        peakGain: 0.1,
        attackSec: 0.002,
      });
    },
  };
}
