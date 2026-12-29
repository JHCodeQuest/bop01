import { describe, expect, it } from 'vitest';
import type {
  A11ySettings,
  DailyRunState,
  FeatureIdea,
} from '../src/engine/types.ts';
import {
  STORAGE_KEYS,
  createDefaultA11y,
  createDefaultStats,
  createStorage,
  type StorageLike,
} from '../src/storage/store.ts';

function createMockStorage(initial: Record<string, string> = {}): StorageLike & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(map.entries());
    },
  };
}

describe('createStorage', () => {
  it('round-trips daily state for matching UK date, returns null for another date, and preserves stats and muted', () => {
    const backend = createMockStorage();
    const store = createStorage(backend);

    store.saveMuted(true);
    store.recordDailyCompletion({
      dateStr: '28/12/2026',
      won: true,
      attemptCount: 2,
    });

    const daily: DailyRunState = {
      dateStr: '29/12/2026',
      hardMode: true,
      attempts: [
        { reached: 4, won: false },
        { reached: 7, won: false, timedOut: true },
        { reached: 10, won: true },
      ],
      status: 'won',
      winTimeMs: 8940,
    };

    store.saveDaily(daily);
    daily.attempts.push({ reached: 1, won: false });

    const loaded = store.loadDaily('29/12/2026');
    expect(loaded).toEqual({
      dateStr: '29/12/2026',
      hardMode: true,
      attempts: [
        { reached: 4, won: false },
        { reached: 7, won: false, timedOut: true },
        { reached: 10, won: true },
      ],
      status: 'won',
      winTimeMs: 8940,
    });
    expect(store.loadDaily('30/12/2026')).toBeNull();
    expect(store.loadMuted()).toBe(true);
    expect(store.loadStats().won).toBe(1);
  });

  it('tracks streaks across consecutive UK dates, skipped days, losses, and idempotent replays', () => {
    const backend = createMockStorage();
    const store = createStorage(backend);

    const first = store.recordDailyCompletion({
      dateStr: '29/12/2026',
      won: true,
      attemptCount: 3,
    });
    expect(first).toEqual({
      played: 1,
      won: 1,
      currentStreak: 1,
      maxStreak: 1,
      lastCompletedDate: '29/12/2026',
      distribution: { '1': 0, '2': 0, '3': 1, '4': 0, '5': 0, X: 0 },
    });

    // Idempotent: calling again for the same date does not double-count
    const duplicate = store.recordDailyCompletion({
      dateStr: '29/12/2026',
      won: true,
      attemptCount: 1,
    });
    expect(duplicate).toEqual(first);

    // Consecutive day across month/year boundary: 29/12/2026 -> 30/12/2026
    const second = store.recordDailyCompletion({
      dateStr: '30/12/2026',
      won: true,
      attemptCount: 2,
    });
    expect(second.played).toBe(2);
    expect(second.won).toBe(2);
    expect(second.currentStreak).toBe(2);
    expect(second.maxStreak).toBe(2);
    expect(second.distribution['2']).toBe(1);

    // Skipped day: 30/12/2026 -> 01/01/2027 resets currentStreak to 1, preserves maxStreak
    const skipped = store.recordDailyCompletion({
      dateStr: '01/01/2027',
      won: true,
      attemptCount: 1,
    });
    expect(skipped.played).toBe(3);
    expect(skipped.won).toBe(3);
    expect(skipped.currentStreak).toBe(1);
    expect(skipped.maxStreak).toBe(2);
    expect(skipped.distribution['1']).toBe(1);

    // Loss resets currentStreak to 0 and increments distribution.X
    const lost = store.recordDailyCompletion({
      dateStr: '02/01/2027',
      won: false,
      attemptCount: 5,
    });
    expect(lost.played).toBe(4);
    expect(lost.won).toBe(3);
    expect(lost.currentStreak).toBe(0);
    expect(lost.maxStreak).toBe(2);
    expect(lost.lastCompletedDate).toBe('02/01/2027');
    expect(lost.distribution.X).toBe(1);
  });

  it('gracefully falls back to clean defaults on corrupt or partial storage payloads', () => {
    const invalidJsonStore = createStorage(
      createMockStorage({
        [STORAGE_KEYS.main]: '{not-json',
        [STORAGE_KEYS.ideas]: '{still-not-json',
      }),
    );
    expect(invalidJsonStore.loadDaily('29/12/2026')).toBeNull();
    expect(invalidJsonStore.loadStats()).toEqual(createDefaultStats());
    expect(invalidJsonStore.loadMuted()).toBe(false);
    expect(invalidJsonStore.loadIdeas()).toEqual([]);

    const nullRootStore = createStorage(
      createMockStorage({
        [STORAGE_KEYS.main]: 'null',
        [STORAGE_KEYS.ideas]: 'null',
      }),
    );
    expect(nullRootStore.loadDaily('29/12/2026')).toBeNull();
    expect(nullRootStore.loadStats()).toEqual(createDefaultStats());
    expect(nullRootStore.loadMuted()).toBe(false);
    expect(nullRootStore.loadIdeas()).toEqual([]);

    const partialCorruptStore = createStorage(
      createMockStorage({
        [STORAGE_KEYS.main]: JSON.stringify({
          daily: { dateStr: '29/12/2026', hardMode: 'nope' },
          stats: { played: 'bad', won: -4, distribution: { '1': 'x', '3': 2 } },
          muted: 'yes',
        }),
        [STORAGE_KEYS.ideas]: JSON.stringify([
          { bad: true },
          {
            id: 'idea-1',
            category: 'New Move',
            title: 'Spin',
            details: '360 twist',
            createdAt: '29/12/2026',
          },
          {
            id: 'idea-2',
            category: 'Invalid Category',
            title: 'Nope',
            details: 'Bad',
            createdAt: '29/12/2026',
          },
        ]),
      }),
    );

    expect(partialCorruptStore.loadDaily('29/12/2026')).toBeNull();
    expect(partialCorruptStore.loadMuted()).toBe(false);
    expect(partialCorruptStore.loadStats()).toEqual({
      played: 0,
      won: 0,
      currentStreak: 0,
      maxStreak: 0,
      lastCompletedDate: null,
      distribution: { '1': 0, '2': 0, '3': 2, '4': 0, '5': 0, X: 0 },
    });
    expect(partialCorruptStore.loadIdeas()).toEqual([
      {
        id: 'idea-1',
        category: 'New Move',
        title: 'Spin',
        details: '360 twist',
        createdAt: '29/12/2026',
      },
    ]);
  });

  it('persists muted state without clobbering daily state or stats', () => {
    const backend = createMockStorage();
    const store = createStorage(backend);

    expect(store.loadMuted()).toBe(false);

    store.saveDaily({
      dateStr: '29/12/2026',
      hardMode: false,
      attempts: [{ reached: 2, won: false }],
      status: 'in_progress',
      winTimeMs: null,
    });
    store.saveMuted(true);

    expect(store.loadMuted()).toBe(true);
    expect(store.loadDaily('29/12/2026')?.attempts).toEqual([
      { reached: 2, won: false },
    ]);
  });

  it('prepends new feature ideas with trimmed fields and UK DD/MM/YYYY createdAt', () => {
    const backend = createMockStorage();
    const store = createStorage(backend);

    const firstList = store.addIdea(
      {
        category: 'New Move',
        title: '  Shake It  ',
        details: '  Accelerometer shake move  ',
      },
      new Date(2026, 11, 29, 10, 0, 0),
    );
    expect(firstList).toHaveLength(1);
    expect(firstList[0]).toMatchObject({
      category: 'New Move',
      title: 'Shake It',
      details: 'Accelerometer shake move',
      createdAt: '29/12/2026',
    });

    const secondList = store.addIdea(
      {
        category: 'Game Mode',
        title: 'Endless Synth',
        details: 'Keep going until miss',
      },
      new Date(2026, 11, 30, 12, 0, 0),
    );
    expect(secondList).toHaveLength(2);
    expect(secondList[0].title).toBe('Endless Synth');
    expect(secondList[0].createdAt).toBe('30/12/2026');
    expect(secondList[1].title).toBe('Shake It');
    expect(secondList[0].id).not.toBe(secondList[1].id);

    const loaded: FeatureIdea[] = store.loadIdeas();
    expect(loaded).toEqual(secondList);
    expect(backend.dump()[STORAGE_KEYS.ideas]).toBeDefined();
  });

  it('never crashes when storage backend throws on getItem or setItem', () => {
    const throwingBackend: StorageLike = {
      getItem(): string | null {
        throw new Error('SecurityError');
      },
      setItem(): void {
        throw new Error('QuotaExceededError');
      },
      removeItem(): void {
        throw new Error('SecurityError');
      },
    };

    const store = createStorage(throwingBackend);

    expect(store.loadDaily('29/12/2026')).toBeNull();
    expect(store.loadStats()).toEqual(createDefaultStats());
    expect(store.loadMuted()).toBe(false);
    expect(store.loadIdeas()).toEqual([]);

    expect(() =>
      store.saveDaily({
        dateStr: '29/12/2026',
        hardMode: false,
        attempts: [],
        status: 'idle',
        winTimeMs: null,
      }),
    ).not.toThrow();
    expect(() => store.saveMuted(true)).not.toThrow();
    expect(() =>
      store.recordDailyCompletion({
        dateStr: '29/12/2026',
        won: true,
        attemptCount: 1,
      }),
    ).not.toThrow();
    expect(() =>
      store.addIdea({
        category: 'Other',
        title: 'Test',
        details: 'Details',
      }),
    ).not.toThrow();
  });

  it('falls back to in-memory storage when globalThis.localStorage throws', () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(
      globalThis,
      'localStorage',
    );
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError: blocked');
      },
    });

    try {
      const store = createStorage();
      store.saveMuted(true);
      store.saveDaily({
        dateStr: '29/12/2026',
        hardMode: false,
        attempts: [{ reached: 5, won: false }],
        status: 'in_progress',
        winTimeMs: null,
      });

      expect(store.loadMuted()).toBe(true);
      expect(store.loadDaily('29/12/2026')?.attempts).toEqual([
        { reached: 5, won: false },
      ]);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
      }
    }
  });

  it('clamps attemptCount into 1..5 and returns isolated clones', () => {
    const backend = createMockStorage();
    const store = createStorage(backend);

    const low = store.recordDailyCompletion({
      dateStr: '29/12/2026',
      won: true,
      attemptCount: 0,
    });
    low.played = 999;
    low.distribution['1'] = 999;
    expect(store.loadStats().played).toBe(1);
    expect(store.loadStats().distribution['1']).toBe(1);

    const high = store.recordDailyCompletion({
      dateStr: '30/12/2026',
      won: true,
      attemptCount: 9,
    });
    expect(high.distribution['5']).toBe(1);

    const ideas = store.addIdea({
      category: 'Sound / Look',
      title: 'Neon Glow',
      details: 'CRT phosphor',
    });
    ideas[0].title = 'Mutated';
    expect(store.loadIdeas()[0].title).toBe('Neon Glow');
  });

  it('loads default A11y settings respecting prefersReducedMotion and round-trips saveA11y inside bop01:v1', () => {
    const backend = createMockStorage();
    const store = createStorage(backend);

    expect(createDefaultA11y()).toEqual({
      voiceCallouts: false,
      highContrast: false,
      slowPlayback: false,
      reducedMotion: false,
      haptics: true,
    });
    expect(createDefaultA11y(true)).toEqual({
      voiceCallouts: false,
      highContrast: false,
      slowPlayback: false,
      reducedMotion: true,
      haptics: true,
    });

    expect(store.loadA11y(false)).toEqual(createDefaultA11y(false));
    expect(store.loadA11y(true)).toEqual(createDefaultA11y(true));

    store.saveMuted(true);
    const custom: A11ySettings = {
      voiceCallouts: true,
      highContrast: true,
      slowPlayback: true,
      reducedMotion: false,
      haptics: false,
    };
    store.saveA11y(custom);
    custom.voiceCallouts = false;

    expect(store.loadA11y(true)).toEqual({
      voiceCallouts: true,
      highContrast: true,
      slowPlayback: true,
      reducedMotion: false,
      haptics: false,
    });
    expect(store.loadMuted()).toBe(true);

    // Saving daily state must preserve saved A11y settings
    store.saveDaily({
      dateStr: '29/12/2026',
      hardMode: true,
      attempts: [{ reached: 3, won: false }],
      status: 'in_progress',
      winTimeMs: null,
    });
    expect(store.loadA11y(true)).toEqual({
      voiceCallouts: true,
      highContrast: true,
      slowPlayback: true,
      reducedMotion: false,
      haptics: false,
    });
  });

  it('repairs older or partially corrupt bop01:v1 payloads lacking valid a11y fields', () => {
    const legacyStore = createStorage(
      createMockStorage({
        [STORAGE_KEYS.main]: JSON.stringify({
          version: 1,
          daily: null,
          stats: createDefaultStats(),
          muted: true,
        }),
      }),
    );
    expect(legacyStore.loadA11y(true)).toEqual({
      voiceCallouts: false,
      highContrast: false,
      slowPlayback: false,
      reducedMotion: true,
      haptics: true,
    });

    const partialCorruptA11y = createStorage(
      createMockStorage({
        [STORAGE_KEYS.main]: JSON.stringify({
          version: 1,
          daily: null,
          stats: createDefaultStats(),
          muted: false,
          a11y: {
            voiceCallouts: true,
            highContrast: 'yes',
            slowPlayback: 1,
            haptics: false,
          },
        }),
      }),
    );
    expect(partialCorruptA11y.loadA11y(true)).toEqual({
      voiceCallouts: true,
      highContrast: false,
      slowPlayback: false,
      reducedMotion: true,
      haptics: false,
    });
  });
});
