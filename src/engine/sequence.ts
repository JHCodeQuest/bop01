import { APP_CONFIG } from '../config.ts';
import { ALL_MOVES, type Move } from './types.ts';

const MS_PER_DAY = 86_400_000;

/**
 * Formats a Date in the user's local calendar timezone as YYYY-MM-DD.
 */
export function formatLocalDate(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseUtcDateMs(dateStr: string): number {
  const [year, month, day] = dateStr.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

/**
 * Computes the 1-indexed puzzle number relative to the configured epoch date.
 * Uses UTC midnight timestamps to prevent DST off-by-one drift.
 */
export function getPuzzleNumber(
  dateStr: string,
  epochStr: string = APP_CONFIG.epochDate,
): number {
  const diffDays = Math.round(
    (parseUtcDateMs(dateStr) - parseUtcDateMs(epochStr)) / MS_PER_DAY,
  );
  return Math.max(1, diffDays + 1);
}

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a move sequence enforcing max 2 consecutive identical moves
 * and ensuring all 4 move types appear when length >= 4.
 */
export function generatePracticeSequence(
  length: number = APP_CONFIG.sequenceLength,
  rng: () => number = Math.random,
): Move[] {
  if (length <= 0) {
    return [];
  }

  const sequence: Move[] = [];
  const seen = new Set<Move>();
  const enforceAllMoves = length >= ALL_MOVES.length;

  for (let i = 0; i < length; i += 1) {
    const forbidden =
      i >= 2 && sequence[i - 1] === sequence[i - 2] ? sequence[i - 1] : null;
    const missing = ALL_MOVES.filter((move) => !seen.has(move));
    const remaining = length - i;

    const candidates =
      enforceAllMoves && remaining <= missing.length
        ? missing
        : ALL_MOVES.filter((move) => move !== forbidden);

    const pickIndex = Math.min(
      candidates.length - 1,
      Math.floor(rng() * candidates.length),
    );
    const chosen = candidates[pickIndex];
    sequence.push(chosen);
    seen.add(chosen);
  }

  return sequence;
}

/**
 * Deterministically generates the daily combo for a given YYYY-MM-DD date string.
 */
export function generateDailySequence(
  dateStr: string,
  length: number = APP_CONFIG.sequenceLength,
): Move[] {
  const rng = mulberry32(fnv1a32(dateStr));
  return generatePracticeSequence(length, rng);
}
