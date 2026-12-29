import { describe, expect, it } from 'vitest';
import { formatAttemptRow, formatShareCard } from '../src/engine/share.ts';

describe('formatAttemptRow', () => {
  it('renders full green row for a winning attempt', () => {
    expect(formatAttemptRow({ reached: 10, won: true }, 10)).toBe('🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩');
  });

  it('renders green, red, and white squares for failed attempts and clamps reached', () => {
    expect(formatAttemptRow({ reached: 0, won: false }, 10)).toBe('🟥⬜⬜⬜⬜⬜⬜⬜⬜⬜');
    expect(formatAttemptRow({ reached: 4, won: false }, 10)).toBe('🟩🟩🟩🟩🟥⬜⬜⬜⬜⬜');
    expect(formatAttemptRow({ reached: 9, won: false }, 10)).toBe('🟩🟩🟩🟩🟩🟩🟩🟩🟩🟥');
    expect(formatAttemptRow({ reached: -3, won: false }, 5)).toBe('🟥⬜⬜⬜⬜');
    expect(formatAttemptRow({ reached: 99, won: true }, 5)).toBe('🟩🟩🟩🟩🟩');
  });
});

describe('formatShareCard', () => {
  it('formats a Normal Mode win with time and omits trailing blank line when url is empty', () => {
    const card = formatShareCard({
      puzzleNumber: 1,
      attempts: [
        { reached: 3, won: false },
        { reached: 7, won: false },
        { reached: 10, won: true },
      ],
      sequenceLength: 10,
      won: true,
      hardMode: false,
      winTimeMs: 11400,
      url: '   ',
    });

    expect(card).toBe(
      [
        'BOP//01 #1 — 3/5 ⚡ 11.4s',
        '🟩🟩🟩🟥⬜⬜⬜⬜⬜⬜',
        '🟩🟩🟩🟩🟩🟩🟩🟥⬜⬜',
        '🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩',
      ].join('\n'),
    );
  });

  it('formats a Hard Mode win with dot separator and trailing URL when provided', () => {
    const card = formatShareCard({
      puzzleNumber: 1,
      attempts: [
        { reached: 5, won: false, timedOut: true },
        { reached: 10, won: true },
      ],
      sequenceLength: 10,
      won: true,
      hardMode: true,
      winTimeMs: 8900,
      url: 'https://bop01.pages.dev',
    });

    expect(card).toBe(
      [
        'BOP//01 #1 — 2/5 🔥 HARD · 8.9s',
        '🟩🟩🟩🟩🟩🟥⬜⬜⬜⬜',
        '🟩🟩🟩🟩🟩🟩🟩🟩🟩🟩',
        'https://bop01.pages.dev',
      ].join('\n'),
    );
  });

  it('formats Normal Mode and Hard Mode losses', () => {
    const normalLoss = formatShareCard({
      puzzleNumber: 1,
      attempts: [
        { reached: 1, won: false },
        { reached: 2, won: false },
        { reached: 3, won: false },
        { reached: 4, won: false },
        { reached: 5, won: false },
      ],
      sequenceLength: 10,
      won: false,
      hardMode: false,
      winTimeMs: null,
    });

    expect(normalLoss).toBe(
      [
        'BOP//01 #1 — X/5',
        '🟩🟥⬜⬜⬜⬜⬜⬜⬜⬜',
        '🟩🟩🟥⬜⬜⬜⬜⬜⬜⬜',
        '🟩🟩🟩🟥⬜⬜⬜⬜⬜⬜',
        '🟩🟩🟩🟩🟥⬜⬜⬜⬜⬜',
        '🟩🟩🟩🟩🟩🟥⬜⬜⬜⬜',
      ].join('\n'),
    );

    const hardLoss = formatShareCard({
      puzzleNumber: 1,
      attempts: [
        { reached: 0, won: false, timedOut: true },
        { reached: 2, won: false },
        { reached: 4, won: false },
        { reached: 6, won: false },
        { reached: 8, won: false, timedOut: true },
      ],
      sequenceLength: 10,
      won: false,
      hardMode: true,
      winTimeMs: null,
    });

    expect(hardLoss).toBe(
      [
        'BOP//01 #1 — X/5 🔥 HARD',
        '🟥⬜⬜⬜⬜⬜⬜⬜⬜⬜',
        '🟩🟩🟥⬜⬜⬜⬜⬜⬜⬜',
        '🟩🟩🟩🟩🟥⬜⬜⬜⬜⬜',
        '🟩🟩🟩🟩🟩🟩🟥⬜⬜⬜',
        '🟩🟩🟩🟩🟩🟩🟩🟩🟥⬜',
      ].join('\n'),
    );
  });

  it('handles null winTimeMs on a win without appending NaNs', () => {
    const normalWinNoTime = formatShareCard({
      puzzleNumber: 4,
      attempts: [{ reached: 10, won: true }],
      sequenceLength: 10,
      won: true,
      hardMode: false,
      winTimeMs: null,
    });
    expect(normalWinNoTime.split('\n')[0]).toBe('BOP//01 #4 — 1/5 ⚡');

    const hardWinNoTime = formatShareCard({
      puzzleNumber: 4,
      attempts: [{ reached: 10, won: true }],
      sequenceLength: 10,
      won: true,
      hardMode: true,
      winTimeMs: null,
    });
    expect(hardWinNoTime.split('\n')[0]).toBe('BOP//01 #4 — 1/5 🔥 HARD');
  });
});
