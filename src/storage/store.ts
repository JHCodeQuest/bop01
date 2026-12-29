import { formatLocalDate, parseUkDateMs } from '../engine/sequence.ts';
import type {
  A11ySettings,
  AttemptRecord,
  DailyRunState,
  FeatureIdea,
  LifetimeStats,
} from '../engine/types.ts';

const MS_PER_DAY = 86_400_000;
const DIST_KEYS = ['1', '2', '3', '4', '5', 'X'] as const;
const VALID_DAILY_STATUSES = new Set<DailyRunState['status']>([
  'idle',
  'in_progress',
  'won',
  'lost',
]);
const VALID_IDEA_CATEGORIES = new Set<FeatureIdea['category']>([
  'New Move',
  'Game Mode',
  'Sound / Look',
  'Other',
]);

export const STORAGE_KEYS = {
  main: 'bop01:v1',
  ideas: 'bop01:ideas:v1',
} as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface BopStore {
  loadDaily(dateStr: string): DailyRunState | null;
  saveDaily(state: DailyRunState): void;
  loadStats(): LifetimeStats;
  recordDailyCompletion(params: {
    dateStr: string;
    won: boolean;
    attemptCount: number;
  }): LifetimeStats;
  loadMuted(): boolean;
  saveMuted(muted: boolean): void;
  loadA11y(prefersReducedMotion?: boolean): A11ySettings;
  saveA11y(settings: A11ySettings): void;
  loadIdeas(): FeatureIdea[];
  addIdea(
    idea: Omit<FeatureIdea, 'id' | 'createdAt'>,
    now?: Date,
  ): FeatureIdea[];
}

interface MainPayload {
  version: 1;
  daily: DailyRunState | null;
  stats: LifetimeStats;
  muted: boolean;
  a11y?: Partial<A11ySettings>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function toNonNegativeInt(value: unknown): number {
  return isNonNegativeInt(value) ? value : 0;
}

function cloneAttempt(attempt: AttemptRecord): AttemptRecord {
  const cloned: AttemptRecord = {
    reached: attempt.reached,
    won: attempt.won,
  };
  if (typeof attempt.timedOut === 'boolean') {
    cloned.timedOut = attempt.timedOut;
  }
  return cloned;
}

function cloneDaily(daily: DailyRunState): DailyRunState {
  return {
    dateStr: daily.dateStr,
    hardMode: daily.hardMode,
    attempts: daily.attempts.map(cloneAttempt),
    status: daily.status,
    winTimeMs: daily.winTimeMs,
  };
}

function cloneStats(stats: LifetimeStats): LifetimeStats {
  return {
    played: stats.played,
    won: stats.won,
    currentStreak: stats.currentStreak,
    maxStreak: stats.maxStreak,
    lastCompletedDate: stats.lastCompletedDate,
    distribution: {
      '1': stats.distribution['1'],
      '2': stats.distribution['2'],
      '3': stats.distribution['3'],
      '4': stats.distribution['4'],
      '5': stats.distribution['5'],
      X: stats.distribution.X,
    },
  };
}

function cloneIdea(idea: FeatureIdea): FeatureIdea {
  return {
    id: idea.id,
    category: idea.category,
    title: idea.title,
    details: idea.details,
    createdAt: idea.createdAt,
  };
}

function cloneA11y(settings: A11ySettings): A11ySettings {
  return {
    voiceCallouts: settings.voiceCallouts,
    highContrast: settings.highContrast,
    slowPlayback: settings.slowPlayback,
    reducedMotion: settings.reducedMotion,
    haptics: settings.haptics,
  };
}

/**
 * Returns a fresh default A11ySettings object.
 */
export function createDefaultA11y(prefersReducedMotion = false): A11ySettings {
  return {
    voiceCallouts: false,
    highContrast: false,
    slowPlayback: false,
    reducedMotion: Boolean(prefersReducedMotion),
    haptics: true,
  };
}

/**
 * Returns a fresh default LifetimeStats object.
 */
export function createDefaultStats(): LifetimeStats {
  return {
    played: 0,
    won: 0,
    currentStreak: 0,
    maxStreak: 0,
    lastCompletedDate: null,
    distribution: {
      '1': 0,
      '2': 0,
      '3': 0,
      '4': 0,
      '5': 0,
      X: 0,
    },
  };
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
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
  };
}

function resolveDefaultBackend(): StorageLike {
  try {
    const candidate = globalThis.localStorage;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      const probeKey = '__bop01_probe__';
      candidate.setItem(probeKey, '1');
      candidate.removeItem(probeKey);
      return candidate;
    }
  } catch {
    // Fall back to in-memory storage when localStorage is blocked or unavailable.
  }
  return createMemoryStorage();
}

function safeGetItem(backend: StorageLike, key: string): string | null {
  try {
    return backend.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(backend: StorageLike, key: string, value: string): void {
  try {
    backend.setItem(key, value);
  } catch {
    // Ignore storage write failures (e.g., private mode / quota exceeded).
  }
}

function parseAttempt(raw: unknown): AttemptRecord | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  if (!isNonNegativeInt(raw.reached) || typeof raw.won !== 'boolean') {
    return null;
  }
  if (raw.timedOut !== undefined && typeof raw.timedOut !== 'boolean') {
    return null;
  }
  const record: AttemptRecord = {
    reached: raw.reached,
    won: raw.won,
  };
  if (typeof raw.timedOut === 'boolean') {
    record.timedOut = raw.timedOut;
  }
  return record;
}

function parseDaily(raw: unknown): DailyRunState | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  if (
    typeof raw.dateStr !== 'string' ||
    raw.dateStr.length === 0 ||
    typeof raw.hardMode !== 'boolean' ||
    !Array.isArray(raw.attempts) ||
    typeof raw.status !== 'string' ||
    !VALID_DAILY_STATUSES.has(raw.status as DailyRunState['status'])
  ) {
    return null;
  }

  const winTimeValid =
    raw.winTimeMs === null ||
    (typeof raw.winTimeMs === 'number' &&
      Number.isFinite(raw.winTimeMs) &&
      raw.winTimeMs >= 0);
  if (!winTimeValid) {
    return null;
  }

  const attempts: AttemptRecord[] = [];
  for (const item of raw.attempts) {
    const parsed = parseAttempt(item);
    if (!parsed) {
      return null;
    }
    attempts.push(parsed);
  }

  return {
    dateStr: raw.dateStr,
    hardMode: raw.hardMode,
    attempts,
    status: raw.status as DailyRunState['status'],
    winTimeMs: raw.winTimeMs as number | null,
  };
}

function parseStats(raw: unknown): LifetimeStats {
  const defaults = createDefaultStats();
  if (!isPlainRecord(raw)) {
    return defaults;
  }

  const distRaw = isPlainRecord(raw.distribution) ? raw.distribution : {};
  const distribution = { ...defaults.distribution };
  for (const key of DIST_KEYS) {
    distribution[key] = toNonNegativeInt(distRaw[key]);
  }

  const lastCompletedDate =
    typeof raw.lastCompletedDate === 'string' &&
    parseUkDateMs(raw.lastCompletedDate) !== null
      ? raw.lastCompletedDate
      : null;

  return {
    played: toNonNegativeInt(raw.played),
    won: toNonNegativeInt(raw.won),
    currentStreak: toNonNegativeInt(raw.currentStreak),
    maxStreak: toNonNegativeInt(raw.maxStreak),
    lastCompletedDate,
    distribution,
  };
}

function parsePartialA11y(raw: unknown): Partial<A11ySettings> | undefined {
  if (!isPlainRecord(raw)) {
    return undefined;
  }

  const parsed: Partial<A11ySettings> = {};
  if (typeof raw.voiceCallouts === 'boolean') {
    parsed.voiceCallouts = raw.voiceCallouts;
  }
  if (typeof raw.highContrast === 'boolean') {
    parsed.highContrast = raw.highContrast;
  }
  if (typeof raw.slowPlayback === 'boolean') {
    parsed.slowPlayback = raw.slowPlayback;
  }
  if (typeof raw.reducedMotion === 'boolean') {
    parsed.reducedMotion = raw.reducedMotion;
  }
  if (typeof raw.haptics === 'boolean') {
    parsed.haptics = raw.haptics;
  }

  return Object.keys(parsed).length > 0 ? parsed : undefined;
}

function resolveA11y(
  partial: Partial<A11ySettings> | undefined,
  prefersReducedMotion = false,
): A11ySettings {
  const defaults = createDefaultA11y(prefersReducedMotion);
  if (!partial) {
    return defaults;
  }
  return {
    voiceCallouts: partial.voiceCallouts ?? defaults.voiceCallouts,
    highContrast: partial.highContrast ?? defaults.highContrast,
    slowPlayback: partial.slowPlayback ?? defaults.slowPlayback,
    reducedMotion: partial.reducedMotion ?? defaults.reducedMotion,
    haptics: partial.haptics ?? defaults.haptics,
  };
}

function createDefaultMainPayload(): MainPayload {
  return {
    version: 1,
    daily: null,
    stats: createDefaultStats(),
    muted: false,
  };
}

function readMainPayload(backend: StorageLike): MainPayload {
  const rawText = safeGetItem(backend, STORAGE_KEYS.main);
  if (!rawText) {
    return createDefaultMainPayload();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return createDefaultMainPayload();
  }

  if (!isPlainRecord(parsed)) {
    return createDefaultMainPayload();
  }

  if ('version' in parsed && parsed.version !== 1) {
    return createDefaultMainPayload();
  }

  const a11y = parsePartialA11y(parsed.a11y);
  const payload: MainPayload = {
    version: 1,
    daily: parseDaily(parsed.daily),
    stats: parseStats(parsed.stats),
    muted: typeof parsed.muted === 'boolean' ? parsed.muted : false,
  };
  if (a11y !== undefined) {
    payload.a11y = a11y;
  }
  return payload;
}

function writeMainPayload(backend: StorageLike, payload: MainPayload): void {
  safeSetItem(backend, STORAGE_KEYS.main, JSON.stringify(payload));
}

function parseIdea(raw: unknown): FeatureIdea | null {
  if (!isPlainRecord(raw)) {
    return null;
  }
  if (
    typeof raw.id !== 'string' ||
    raw.id.length === 0 ||
    typeof raw.category !== 'string' ||
    !VALID_IDEA_CATEGORIES.has(raw.category as FeatureIdea['category']) ||
    typeof raw.title !== 'string' ||
    typeof raw.details !== 'string' ||
    typeof raw.createdAt !== 'string'
  ) {
    return null;
  }

  return {
    id: raw.id,
    category: raw.category as FeatureIdea['category'],
    title: raw.title,
    details: raw.details,
    createdAt: raw.createdAt,
  };
}

function readIdeas(backend: StorageLike): FeatureIdea[] {
  const rawText = safeGetItem(backend, STORAGE_KEYS.ideas);
  if (!rawText) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  const valid: FeatureIdea[] = [];
  for (const item of parsed) {
    const idea = parseIdea(item);
    if (idea) {
      valid.push(idea);
    }
  }
  return valid;
}

/**
 * Creates a resilient, versioned local persistence store for BOP//01.
 */
export function createStorage(backend?: StorageLike): BopStore {
  const storage = backend ?? resolveDefaultBackend();
  let ideaCounter = 0;

  return {
    loadDaily(dateStr: string): DailyRunState | null {
      const payload = readMainPayload(storage);
      if (!payload.daily || payload.daily.dateStr !== dateStr) {
        return null;
      }
      return cloneDaily(payload.daily);
    },

    saveDaily(state: DailyRunState): void {
      const payload = readMainPayload(storage);
      payload.daily = cloneDaily(state);
      writeMainPayload(storage, payload);
    },

    loadStats(): LifetimeStats {
      return cloneStats(readMainPayload(storage).stats);
    },

    recordDailyCompletion({
      dateStr,
      won,
      attemptCount,
    }: {
      dateStr: string;
      won: boolean;
      attemptCount: number;
    }): LifetimeStats {
      const payload = readMainPayload(storage);
      const stats = payload.stats;

      if (stats.lastCompletedDate === dateStr) {
        return cloneStats(stats);
      }

      stats.played += 1;

      if (won) {
        stats.won += 1;
        const safeCount = Number.isFinite(attemptCount)
          ? Math.trunc(attemptCount)
          : 1;
        const clamped = Math.max(1, Math.min(5, safeCount));
        const bucket = String(clamped) as '1' | '2' | '3' | '4' | '5';
        stats.distribution[bucket] += 1;

        let nextStreak = 1;
        if (stats.lastCompletedDate !== null) {
          const prevMs = parseUkDateMs(stats.lastCompletedDate);
          const currMs = parseUkDateMs(dateStr);
          if (prevMs !== null && currMs !== null) {
            const diffDays = Math.round((currMs - prevMs) / MS_PER_DAY);
            if (diffDays === 1) {
              nextStreak = stats.currentStreak + 1;
            }
          }
        }

        stats.currentStreak = nextStreak;
        stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak);
      } else {
        stats.distribution.X += 1;
        stats.currentStreak = 0;
      }

      stats.lastCompletedDate = dateStr;
      writeMainPayload(storage, payload);
      return cloneStats(stats);
    },

    loadMuted(): boolean {
      return readMainPayload(storage).muted;
    },

    saveMuted(muted: boolean): void {
      const payload = readMainPayload(storage);
      payload.muted = muted;
      writeMainPayload(storage, payload);
    },

    loadA11y(prefersReducedMotion = false): A11ySettings {
      return resolveA11y(readMainPayload(storage).a11y, prefersReducedMotion);
    },

    saveA11y(settings: A11ySettings): void {
      const payload = readMainPayload(storage);
      payload.a11y = cloneA11y(settings);
      writeMainPayload(storage, payload);
    },

    loadIdeas(): FeatureIdea[] {
      return readIdeas(storage).map(cloneIdea);
    },

    addIdea(
      idea: Omit<FeatureIdea, 'id' | 'createdAt'>,
      now: Date = new Date(),
    ): FeatureIdea[] {
      ideaCounter += 1;
      const newIdea: FeatureIdea = {
        id: `idea-${now.getTime()}-${ideaCounter}`,
        category: idea.category,
        title: idea.title.trim(),
        details: idea.details.trim(),
        createdAt: formatLocalDate(now),
      };

      const next = [newIdea, ...readIdeas(storage)];
      safeSetItem(storage, STORAGE_KEYS.ideas, JSON.stringify(next));
      return next.map(cloneIdea);
    },
  };
}
