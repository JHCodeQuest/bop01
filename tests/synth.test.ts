import { describe, expect, it, vi } from 'vitest';
import {
  createSynth,
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  type AudioContextLike,
  type AudioNodeLike,
  type AudioParamLike,
  type BiquadFilterNodeLike,
  type GainNodeLike,
  type OscillatorNodeLike,
} from '../src/audio/synth.ts';

interface ParamEvent {
  method: 'setValueAtTime' | 'exponentialRampToValueAtTime' | 'linearRampToValueAtTime';
  value: number;
  time: number;
}

interface SpyParam extends AudioParamLike {
  events: ParamEvent[];
}

interface SpyOscillator extends OscillatorNodeLike {
  frequency: SpyParam;
  startedAt: number | undefined;
  stoppedAt: number | undefined;
  connections: AudioNodeLike[];
}

interface SpyGain extends GainNodeLike {
  gain: SpyParam;
  connections: AudioNodeLike[];
}

interface SpyFilter extends BiquadFilterNodeLike {
  frequency: SpyParam;
  Q: SpyParam;
  connections: AudioNodeLike[];
}

interface SpyBufferSource extends AudioBufferSourceNodeLike {
  startedAt: number | undefined;
  stoppedAt: number | undefined;
  connections: AudioNodeLike[];
}

function createSpyParam(initialValue: number): SpyParam {
  const events: ParamEvent[] = [];
  return {
    value: initialValue,
    events,
    setValueAtTime(value: number, startTime: number): void {
      events.push({ method: 'setValueAtTime', value, time: startTime });
    },
    exponentialRampToValueAtTime(value: number, endTime: number): void {
      events.push({ method: 'exponentialRampToValueAtTime', value, time: endTime });
    },
    linearRampToValueAtTime(value: number, endTime: number): void {
      events.push({ method: 'linearRampToValueAtTime', value, time: endTime });
    },
  };
}

function createSpyAudioContext(options?: {
  state?: AudioContextState | string;
  currentTime?: number;
  rejectResume?: boolean;
  includeFilter?: boolean;
  includeBuffer?: boolean;
}) {
  const oscillators: SpyOscillator[] = [];
  const gains: SpyGain[] = [];
  const filters: SpyFilter[] = [];
  const bufferSources: SpyBufferSource[] = [];
  const buffers: Array<{ channels: number; length: number; sampleRate: number }> = [];
  let resumeCalls = 0;

  const destination: AudioNodeLike = {
    connect() {
      return destination;
    },
  };

  const ctx: AudioContextLike = {
    currentTime: options?.currentTime ?? 1.0,
    sampleRate: 44100,
    state: options?.state ?? 'running',
    destination,
    resume() {
      resumeCalls += 1;
      if (options?.rejectResume) {
        return Promise.reject(new Error('iOS Safari gesture blocked'));
      }
      return Promise.resolve();
    },
    createOscillator(): OscillatorNodeLike {
      const connections: AudioNodeLike[] = [];
      const osc: SpyOscillator = {
        type: 'sine',
        frequency: createSpyParam(440),
        startedAt: undefined,
        stoppedAt: undefined,
        connections,
        connect(dest: AudioNodeLike): AudioNodeLike {
          connections.push(dest);
          return dest;
        },
        start(when = 0): void {
          osc.startedAt = when;
        },
        stop(when = 0): void {
          osc.stoppedAt = when;
        },
      };
      oscillators.push(osc);
      return osc;
    },
    createGain(): GainNodeLike {
      const connections: AudioNodeLike[] = [];
      const gainNode: SpyGain = {
        gain: createSpyParam(1),
        connections,
        connect(dest: AudioNodeLike): AudioNodeLike {
          connections.push(dest);
          return dest;
        },
      };
      gains.push(gainNode);
      return gainNode;
    },
  };

  if (options?.includeFilter !== false) {
    ctx.createBiquadFilter = (): BiquadFilterNodeLike => {
      const connections: AudioNodeLike[] = [];
      const filter: SpyFilter = {
        type: 'lowpass',
        frequency: createSpyParam(350),
        Q: createSpyParam(1),
        connections,
        connect(dest: AudioNodeLike): AudioNodeLike {
          connections.push(dest);
          return dest;
        },
      };
      filters.push(filter);
      return filter;
    };
  }

  if (options?.includeBuffer !== false) {
    ctx.createBuffer = (channels: number, length: number, sampleRate: number): AudioBufferLike => {
      buffers.push({ channels, length, sampleRate });
      const channelData = new Float32Array(length);
      return {
        getChannelData() {
          return channelData;
        },
      };
    };
    ctx.createBufferSource = (): AudioBufferSourceNodeLike => {
      const connections: AudioNodeLike[] = [];
      const src: SpyBufferSource = {
        buffer: null,
        startedAt: undefined,
        stoppedAt: undefined,
        connections,
        connect(dest: AudioNodeLike): AudioNodeLike {
          connections.push(dest);
          return dest;
        },
        start(when = 0): void {
          src.startedAt = when;
        },
        stop(when = 0): void {
          src.stoppedAt = when;
        },
      };
      bufferSources.push(src);
      return src;
    };
  }

  return {
    ctx,
    oscillators,
    gains,
    filters,
    buffers,
    bufferSources,
    get resumeCalls() {
      return resumeCalls;
    },
  };
}

function getPeakGain(gain: SpyGain): number {
  const values = [gain.gain.value, ...gain.gain.events.map((e) => e.value)];
  return Math.max(...values);
}

describe('createSynth', () => {
  it('lazily creates AudioContext only on unlock() or unmuted play*(), and only creates it once', () => {
    const spy = createSpyAudioContext({ state: 'suspended' });
    const createContext = vi.fn(() => spy.ctx);

    const synth = createSynth({ createContext });
    expect(createContext).not.toHaveBeenCalled();

    synth.unlock();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(spy.resumeCalls).toBe(1);

    synth.unlock();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(spy.resumeCalls).toBe(2);
  });

  it('catches rejected resume() promises silently during unlock() and play*()', async () => {
    const spy = createSpyAudioContext({ state: 'suspended', rejectResume: true });
    const synth = createSynth({ createContext: () => spy.ctx });

    expect(() => synth.unlock()).not.toThrow();
    expect(() => synth.playMove('bop')).not.toThrow();
    await Promise.resolve();
    expect(spy.resumeCalls).toBe(2);
  });

  it('creates and resumes suspended AudioContext when playMove is called unmuted', () => {
    const spy = createSpyAudioContext({ state: 'suspended' });
    const createContext = vi.fn(() => spy.ctx);
    const synth = createSynth({ createContext });

    synth.playMove('bop');

    expect(createContext).toHaveBeenCalledTimes(1);
    expect(spy.resumeCalls).toBe(1);
    expect(spy.oscillators.length).toBeGreaterThan(0);
  });

  it('creates zero nodes and does not instantiate AudioContext when muted', () => {
    const spy = createSpyAudioContext();
    const createContext = vi.fn(() => spy.ctx);

    const synth = createSynth({ createContext, muted: true });
    expect(synth.isMuted()).toBe(true);

    synth.playMove('bop');
    synth.playMove('twist');
    synth.playMove('pull');
    synth.playMove('flick');
    synth.playError();
    synth.playWin();
    synth.playTick();

    expect(createContext).not.toHaveBeenCalled();
    expect(spy.oscillators).toHaveLength(0);
    expect(spy.gains).toHaveLength(0);
    expect(spy.bufferSources).toHaveLength(0);

    synth.setMuted(false);
    expect(synth.isMuted()).toBe(false);
    synth.playTick();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(spy.oscillators.length).toBeGreaterThan(0);

    const countBeforeReMute = spy.oscillators.length;
    synth.setMuted(true);
    synth.playWin();
    expect(spy.oscillators.length).toBe(countBeforeReMute);
  });

  it('synthesizes 4 distinct move voices with safe gain staging and start/stop lifecycle', () => {
    const signatures: Array<{
      move: 'bop' | 'twist' | 'pull' | 'flick';
      types: string[];
      startFreqs: number[];
      endFreqs: number[];
      hasBufferNoise: boolean;
    }> = [];

    for (const move of ['bop', 'twist', 'pull', 'flick'] as const) {
      const spy = createSpyAudioContext({ currentTime: 2.0 });
      const synth = createSynth({ createContext: () => spy.ctx });
      synth.playMove(move);

      expect(spy.oscillators.length).toBeGreaterThan(0);

      for (const osc of spy.oscillators) {
        expect(osc.startedAt).toBeDefined();
        expect(osc.stoppedAt).toBeDefined();
        expect(osc.stoppedAt!).toBeGreaterThan(osc.startedAt!);
        expect(osc.connections.length).toBeGreaterThan(0);
      }

      for (const gain of spy.gains) {
        expect(getPeakGain(gain)).toBeLessThanOrEqual(0.35);
        const lastEvent = gain.gain.events[gain.gain.events.length - 1];
        expect(lastEvent).toBeDefined();
        expect(lastEvent!.value).toBeLessThanOrEqual(0.001);
        expect(lastEvent!.value).toBeGreaterThan(0);
      }

      for (const src of spy.bufferSources) {
        expect(src.startedAt).toBeDefined();
        expect(src.stoppedAt).toBeDefined();
        expect(src.stoppedAt!).toBeGreaterThan(src.startedAt!);
      }

      const primary = spy.oscillators[0]!;
      const startFreq = primary.frequency.events[0]?.value ?? primary.frequency.value;
      const endFreq =
        primary.frequency.events[primary.frequency.events.length - 1]?.value ??
        primary.frequency.value;

      signatures.push({
        move,
        types: spy.oscillators.map((o) => o.type),
        startFreqs: spy.oscillators.map((o) => o.frequency.events[0]?.value ?? o.frequency.value),
        endFreqs: spy.oscillators.map(
          (o) => o.frequency.events[o.frequency.events.length - 1]?.value ?? o.frequency.value
        ),
        hasBufferNoise: spy.bufferSources.length > 0,
      });

      // Specific move expectations
      if (move === 'bop') {
        expect(startFreq).toBeGreaterThan(endFreq);
        expect(startFreq).toBeLessThanOrEqual(240);
      }
      if (move === 'twist') {
        expect(spy.oscillators.length).toBeGreaterThanOrEqual(2);
        expect(spy.filters.length).toBeGreaterThan(0);
      }
      if (move === 'pull') {
        expect(endFreq).toBeGreaterThan(startFreq);
      }
      if (move === 'flick') {
        expect(startFreq).toBeGreaterThanOrEqual(900);
        expect(spy.bufferSources.length).toBeGreaterThan(0);
      }
    }

    const serialized = signatures.map((s) =>
      JSON.stringify({
        types: s.types,
        startFreqs: s.startFreqs,
        endFreqs: s.endFreqs,
        hasBufferNoise: s.hasBufferNoise,
      })
    );
    expect(new Set(serialized).size).toBe(4);
  });

  it('plays a distinct low sawtooth buzz for playError()', () => {
    const spy = createSpyAudioContext({ currentTime: 1.5 });
    const synth = createSynth({ createContext: () => spy.ctx });

    synth.playError();

    expect(spy.oscillators.length).toBeGreaterThanOrEqual(1);
    const osc = spy.oscillators[0]!;
    expect(osc.type).toBe('sawtooth');
    expect(osc.startedAt).toBeDefined();
    expect(osc.stoppedAt).toBeDefined();
    expect(osc.stoppedAt! - osc.startedAt!).toBeGreaterThanOrEqual(0.18);

    const startFreq = osc.frequency.events[0]?.value ?? osc.frequency.value;
    const endFreq = osc.frequency.events[osc.frequency.events.length - 1]?.value ?? osc.frequency.value;
    expect(startFreq).toBeLessThanOrEqual(200);
    expect(endFreq).toBeLessThan(startFreq);

    for (const gain of spy.gains) {
      expect(getPeakGain(gain)).toBeLessThanOrEqual(0.35);
    }
  });

  it('plays a 4-note ascending major arpeggio (C5, E5, G5, C6) for playWin()', () => {
    const spy = createSpyAudioContext({ currentTime: 3.0 });
    const synth = createSynth({ createContext: () => spy.ctx });

    synth.playWin();

    expect(spy.oscillators).toHaveLength(4);
    const freqs = spy.oscillators.map(
      (osc) => osc.frequency.events[0]?.value ?? osc.frequency.value
    );
    expect(freqs[0]).toBeCloseTo(523.25, 1);
    expect(freqs[1]).toBeCloseTo(659.25, 1);
    expect(freqs[2]).toBeCloseTo(783.99, 1);
    expect(freqs[3]).toBeCloseTo(1046.5, 1);

    for (let i = 1; i < spy.oscillators.length; i++) {
      expect(spy.oscillators[i]!.startedAt!).toBeGreaterThan(spy.oscillators[i - 1]!.startedAt!);
    }
    for (const osc of spy.oscillators) {
      expect(osc.stoppedAt!).toBeGreaterThan(osc.startedAt!);
    }
    for (const gain of spy.gains) {
      expect(getPeakGain(gain)).toBeLessThanOrEqual(0.35);
    }
  });

  it('plays a subtle short high click (<= 0.12 peak gain) for playTick()', () => {
    const spy = createSpyAudioContext({ currentTime: 4.0 });
    const synth = createSynth({ createContext: () => spy.ctx });

    synth.playTick();

    expect(spy.oscillators).toHaveLength(1);
    const osc = spy.oscillators[0]!;
    const freq = osc.frequency.events[0]?.value ?? osc.frequency.value;
    expect(freq).toBeGreaterThanOrEqual(1200);
    expect(osc.stoppedAt! - osc.startedAt!).toBeLessThanOrEqual(0.08);
    expect(getPeakGain(spy.gains[0]!)).toBeLessThanOrEqual(0.12);
  });

  it('works without throwing when optional filter/buffer factories are missing or AudioContext is unavailable', () => {
    const minimalSpy = createSpyAudioContext({ includeFilter: false, includeBuffer: false });
    const minimalSynth = createSynth({ createContext: () => minimalSpy.ctx });
    expect(() => {
      minimalSynth.unlock();
      minimalSynth.playMove('bop');
      minimalSynth.playMove('twist');
      minimalSynth.playMove('pull');
      minimalSynth.playMove('flick');
      minimalSynth.playError();
      minimalSynth.playWin();
      minimalSynth.playTick();
    }).not.toThrow();

    const nullSynth = createSynth({ createContext: () => null });
    expect(() => {
      nullSynth.unlock();
      nullSynth.setMuted(false);
      nullSynth.playMove('bop');
      nullSynth.playError();
      nullSynth.playWin();
      nullSynth.playTick();
      expect(nullSynth.isMuted()).toBe(false);
    }).not.toThrow();

    // Global fallback when window.AudioContext / webkitAudioContext are undefined
    const globalObj = globalThis as unknown as {
      AudioContext?: unknown;
      webkitAudioContext?: unknown;
    };
    const origAC = globalObj.AudioContext;
    const origWebkit = globalObj.webkitAudioContext;
    delete globalObj.AudioContext;
    delete globalObj.webkitAudioContext;
    try {
      const fallbackSynth = createSynth();
      expect(() => {
        fallbackSynth.unlock();
        fallbackSynth.playMove('flick');
        fallbackSynth.playError();
        fallbackSynth.playWin();
        fallbackSynth.playTick();
      }).not.toThrow();
    } finally {
      if (origAC !== undefined) globalObj.AudioContext = origAC;
      if (origWebkit !== undefined) globalObj.webkitAudioContext = origWebkit;
    }
  });
});
