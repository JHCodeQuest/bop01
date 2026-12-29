import { describe, expect, it } from 'vitest';
import { ALL_MOVES, type Move } from '../src/engine/types.ts';
import {
  formatLocalDate,
  generateDailySequence,
  generatePracticeSequence,
  getPuzzleNumber,
  parseUkDateMs,
} from '../src/engine/sequence.ts';

function hasMaxTwoConsecutive(seq: readonly Move[]): boolean {
  for (let i = 2; i < seq.length; i += 1) {
    if (seq[i] === seq[i - 1] && seq[i] === seq[i - 2]) {
      return false;
    }
  }
  return true;
}

function containsAllMoves(seq: readonly Move[]): boolean {
  const present = new Set(seq);
  return ALL_MOVES.every((move) => present.has(move));
}

function addDaysUtcUk(dateStr: string, days: number): string {
  const [day, month, year] = dateStr.split('/').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  return `${d}/${m}/${y}`;
}

describe('formatLocalDate', () => {
  it('formats local calendar date as UK DD/MM/YYYY', () => {
    expect(formatLocalDate(new Date(2026, 11, 29))).toBe('29/12/2026');
    expect(formatLocalDate(new Date(2026, 0, 5))).toBe('05/01/2026');
  });
});

describe('parseUkDateMs', () => {
  it('parses valid DD/MM/YYYY dates to UTC midnight and rejects malformed or impossible dates', () => {
    expect(parseUkDateMs('29/12/2026')).toBe(Date.UTC(2026, 11, 29));
    expect(parseUkDateMs('2026-12-29')).toBeNull();
    expect(parseUkDateMs('31/02/2026')).toBeNull();
    expect(parseUkDateMs('not-a-date')).toBeNull();
    expect(parseUkDateMs('')).toBeNull();
  });
});

describe('getPuzzleNumber', () => {
  it('returns 1 on epoch date, increments daily, and clamps pre-epoch dates to 1', () => {
    expect(getPuzzleNumber('29/12/2026')).toBe(1);
    expect(getPuzzleNumber('30/12/2026')).toBe(2);
    expect(getPuzzleNumber('20/12/2026')).toBe(1);
  });

  it('safely returns 1 for malformed date strings instead of NaN', () => {
    expect(getPuzzleNumber('')).toBe(1);
    expect(getPuzzleNumber('2026-12-29')).toBe(1);
    expect(getPuzzleNumber('31/02/2026')).toBe(1);
    expect(getPuzzleNumber('invalid')).toBe(1);
  });

  it('increments monotonically by 1 across 365 consecutive days without DST drift', () => {
    for (let offset = 0; offset < 365; offset += 1) {
      const dateStr = addDaysUtcUk('29/12/2026', offset);
      expect(getPuzzleNumber(dateStr)).toBe(offset + 1);
    }
  });
});

describe('generateDailySequence', () => {
  it('is deterministic for a given date and differs across dates', () => {
    const seqA1 = generateDailySequence('29/12/2026');
    const seqA2 = generateDailySequence('29/12/2026');
    const seqB = generateDailySequence('30/12/2026');

    expect(seqA1).toEqual(seqA2);
    expect(seqA1).toHaveLength(10);
    expect(seqB).toHaveLength(10);
    expect(seqA1).not.toEqual(seqB);
  });

  it('satisfies length, max-2-consecutive, and all-4-moves constraints across 365 days', () => {
    for (let offset = 0; offset < 365; offset += 1) {
      const dateStr = addDaysUtcUk('29/12/2026', offset);
      const seq = generateDailySequence(dateStr);

      expect(seq).toHaveLength(10);
      expect(hasMaxTwoConsecutive(seq)).toBe(true);
      expect(containsAllMoves(seq)).toBe(true);
    }
  });
});

describe('generatePracticeSequence', () => {
  it('satisfies length, max-2-consecutive, and all-4-moves constraints across multiple runs', () => {
    for (let run = 0; run < 100; run += 1) {
      let state = (run + 1) * 2654435761;
      const seededRng = (): number => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };

      const seq = generatePracticeSequence(10, seededRng);
      expect(seq).toHaveLength(10);
      expect(hasMaxTwoConsecutive(seq)).toBe(true);
      expect(containsAllMoves(seq)).toBe(true);
    }

    for (const constantRng of [-0.5, 0, 0.999999].map((v) => () => v)) {
      const seq = generatePracticeSequence(10, constantRng);
      expect(seq).toHaveLength(10);
      expect(hasMaxTwoConsecutive(seq)).toBe(true);
      expect(containsAllMoves(seq)).toBe(true);
    }
  });
});
