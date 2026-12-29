import { describe, expect, it } from 'vitest';
import { createGameEngine } from '../src/engine/game.ts';
import type { DailyRunState, Move } from '../src/engine/types.ts';

const SAMPLE_SEQ: Move[] = [
  'bop',
  'twist',
  'pull',
  'flick',
  'bop',
  'pull',
  'twist',
  'flick',
  'bop',
  'twist',
];

const ALT_SEQ: Move[] = [
  'flick',
  'pull',
  'twist',
  'bop',
  'flick',
  'twist',
  'pull',
  'bop',
  'flick',
  'pull',
];

function wrongMoveFor(expected: Move): Move {
  return expected === 'bop' ? 'twist' : 'bop';
}

describe('createGameEngine', () => {
  it('completes Full Combo Mastery on Attempt 1 and records exact winTimeMs from first to last input', () => {
    const engine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
    });

    expect(engine.getSnapshot().phase).toBe('idle');
    expect(engine.startAttempt(1000)).toBe(true);
    expect(engine.getSnapshot().phase).toBe('watching');
    expect(engine.finishPlayback()).toBe(true);
    expect(engine.getSnapshot().phase).toBe('playing');

    for (let i = 0; i < SAMPLE_SEQ.length - 1; i += 1) {
      const res = engine.submitMove(SAMPLE_SEQ[i], 5000 + i * 500);
      expect(res).toEqual({ accepted: true, outcome: 'correct', stepIndex: i + 1 });
    }

    const winRes = engine.submitMove(SAMPLE_SEQ[9], 16400);
    expect(winRes).toEqual({ accepted: true, outcome: 'won', stepIndex: 10 });

    const snap = engine.getSnapshot();
    expect(snap.phase).toBe('won');
    expect(snap.winTimeMs).toBe(11400); // 16400 - 5000 (first input to 10th input)
    expect(snap.attemptIndex).toBe(1);
    expect(snap.attempts).toEqual([{ reached: 10, won: true }]);
    expect(snap.hardModeLocked).toBe(true);
  });

  it('completes Full Combo Mastery on Attempt 3 after two failed attempts', () => {
    const engine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
    });

    // Attempt 1: miss on 1st move (step 0)
    expect(engine.startAttempt()).toBe(true);
    expect(engine.finishPlayback()).toBe(true);
    const miss0 = engine.submitMove(wrongMoveFor(SAMPLE_SEQ[0]), 1000);
    expect(miss0).toEqual({ accepted: true, outcome: 'wrong', stepIndex: 0 });
    expect(engine.getSnapshot().phase).toBe('attempt_failed');
    expect(engine.getSnapshot().lastWrongStep).toBe(0);

    // Attempt 2: miss on 5th move (step 4)
    expect(engine.startAttempt()).toBe(true);
    expect(engine.finishPlayback()).toBe(true);
    for (let i = 0; i < 4; i += 1) {
      expect(engine.submitMove(SAMPLE_SEQ[i], 2000 + i * 100).outcome).toBe('correct');
    }
    const miss4 = engine.submitMove(wrongMoveFor(SAMPLE_SEQ[4]), 2500);
    expect(miss4).toEqual({ accepted: true, outcome: 'wrong', stepIndex: 4 });
    expect(engine.getSnapshot().lastWrongStep).toBe(4);

    // Attempt 3: win
    expect(engine.startAttempt()).toBe(true);
    expect(engine.finishPlayback()).toBe(true);
    for (let i = 0; i < 9; i += 1) {
      engine.submitMove(SAMPLE_SEQ[i], 10000 + i * 200);
    }
    const winRes = engine.submitMove(SAMPLE_SEQ[9], 18900);
    expect(winRes).toEqual({ accepted: true, outcome: 'won', stepIndex: 10 });

    const snap = engine.getSnapshot();
    expect(snap.phase).toBe('won');
    expect(snap.winTimeMs).toBe(8900);
    expect(snap.attemptIndex).toBe(3);
    expect(snap.attempts).toEqual([
      { reached: 0, won: false },
      { reached: 4, won: false },
      { reached: 10, won: true },
    ]);
  });

  it('transitions to lost when failing on the 5th attempt', () => {
    const engine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
    });

    for (let attempt = 0; attempt < 4; attempt += 1) {
      expect(engine.startAttempt()).toBe(true);
      expect(engine.finishPlayback()).toBe(true);
      const res = engine.submitMove(wrongMoveFor(SAMPLE_SEQ[0]), 1000);
      expect(res.outcome).toBe('wrong');
      expect(engine.getSnapshot().phase).toBe('attempt_failed');
    }

    expect(engine.startAttempt()).toBe(true);
    expect(engine.finishPlayback()).toBe(true);
    expect(engine.submitMove(SAMPLE_SEQ[0], 5000).outcome).toBe('correct');
    const finalFail = engine.submitMove(wrongMoveFor(SAMPLE_SEQ[1]), 5200);
    expect(finalFail).toEqual({ accepted: true, outcome: 'lost', stepIndex: 1 });

    const snap = engine.getSnapshot();
    expect(snap.phase).toBe('lost');
    expect(snap.attemptIndex).toBe(5);
    expect(snap.attempts).toHaveLength(5);
    expect(snap.attempts[4]).toEqual({ reached: 1, won: false });
    expect(engine.startAttempt()).toBe(false);
  });

  it('ignores stray inputs during idle, watching, attempt_failed, won, and lost without mutating state', () => {
    const engine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
    });

    // idle
    expect(engine.submitMove('bop', 100)).toEqual({
      accepted: false,
      outcome: 'ignored',
      stepIndex: 0,
    });
    expect(engine.getSnapshot().attempts).toEqual([]);

    // watching
    expect(engine.startAttempt()).toBe(true);
    expect(engine.submitMove('bop', 200)).toEqual({
      accepted: false,
      outcome: 'ignored',
      stepIndex: 0,
    });
    expect(engine.getSnapshot().phase).toBe('watching');

    // attempt_failed
    expect(engine.finishPlayback()).toBe(true);
    engine.submitMove(wrongMoveFor(SAMPLE_SEQ[0]), 300);
    expect(engine.getSnapshot().phase).toBe('attempt_failed');
    expect(engine.submitMove('bop', 400)).toEqual({
      accepted: false,
      outcome: 'ignored',
      stepIndex: 0,
    });
    expect(engine.getSnapshot().attempts).toHaveLength(1);

    // won
    expect(engine.startAttempt()).toBe(true);
    expect(engine.finishPlayback()).toBe(true);
    for (let i = 0; i < SAMPLE_SEQ.length; i += 1) {
      engine.submitMove(SAMPLE_SEQ[i], 1000 + i * 100);
    }
    expect(engine.getSnapshot().phase).toBe('won');
    expect(engine.submitMove('bop', 9999)).toEqual({
      accepted: false,
      outcome: 'ignored',
      stepIndex: 10,
    });
    expect(engine.getSnapshot().attempts).toHaveLength(2);
    expect(engine.getSnapshot().winTimeMs).toBe(900);

    // lost
    const loseEngine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
      maxAttempts: 1,
    });
    loseEngine.startAttempt();
    loseEngine.finishPlayback();
    loseEngine.submitMove(wrongMoveFor(SAMPLE_SEQ[0]), 100);
    expect(loseEngine.getSnapshot().phase).toBe('lost');
    expect(loseEngine.submitMove(SAMPLE_SEQ[0], 200)).toEqual({
      accepted: false,
      outcome: 'ignored',
      stepIndex: 0,
    });
    expect(loseEngine.getSnapshot().attempts).toHaveLength(1);
  });

  it('allows Hard Mode toggle in daily idle, locks permanently once Attempt 1 begins, and stays unlocked in Practice', () => {
    const engine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
      practiceGenerator: () => ALT_SEQ,
    });

    expect(engine.getSnapshot().hardMode).toBe(false);
    expect(engine.setHardMode(true)).toBe(true);
    expect(engine.getSnapshot().hardMode).toBe(true);
    expect(engine.setHardMode(false)).toBe(true);
    expect(engine.setHardMode(true)).toBe(true);

    // Start Daily Attempt 1 -> hardModeLocked becomes true immediately
    expect(engine.startAttempt()).toBe(true);
    expect(engine.getSnapshot().hardModeLocked).toBe(true);
    expect(engine.setHardMode(false)).toBe(false);
    expect(engine.getSnapshot().hardMode).toBe(true);

    // Even after attempt_failed in daily, hard mode stays locked
    expect(engine.finishPlayback()).toBe(true);
    engine.submitMove(wrongMoveFor(SAMPLE_SEQ[0]), 100);
    expect(engine.getSnapshot().phase).toBe('attempt_failed');
    expect(engine.setHardMode(false)).toBe(false);
    expect(engine.getSnapshot().hardMode).toBe(true);

    // Practice mode stays unlocked across runs
    engine.switchMode('practice');
    expect(engine.getSnapshot().mode).toBe('practice');
    expect(engine.getSnapshot().hardModeLocked).toBe(false);
    expect(engine.setHardMode(true)).toBe(true);
    engine.startAttempt();
    // Cannot toggle while watching/playing
    expect(engine.setHardMode(false)).toBe(false);
    engine.finishPlayback();
    expect(engine.setHardMode(false)).toBe(false);
    engine.submitMove(wrongMoveFor(ALT_SEQ[0]), 100);
    expect(engine.getSnapshot().phase).toBe('attempt_failed');
    expect(engine.getSnapshot().hardModeLocked).toBe(false);
    expect(engine.setHardMode(false)).toBe(true);
    expect(engine.getSnapshot().hardMode).toBe(false);

    // Resetting practice preserves practice hardMode preference
    expect(engine.setHardMode(true)).toBe(true);
    engine.resetPractice();
    expect(engine.getSnapshot().phase).toBe('idle');
    expect(engine.getSnapshot().hardMode).toBe(true);
    expect(engine.getSnapshot().hardModeLocked).toBe(false);
  });

  it('handles expireMoveTimer in Hard Mode, ignores in Normal Mode, and ignores late expiry after winning move 10', () => {
    // Normal Mode ignores timer expiry
    const normalEngine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
    });
    normalEngine.startAttempt();
    normalEngine.finishPlayback();
    expect(normalEngine.expireMoveTimer()).toEqual({
      accepted: false,
      outcome: 'ignored',
      stepIndex: 0,
    });
    expect(normalEngine.getSnapshot().phase).toBe('playing');

    // Hard Mode expires into attempt_failed then lost
    const hardEngine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
      maxAttempts: 2,
    });
    hardEngine.setHardMode(true);
    hardEngine.startAttempt();
    hardEngine.finishPlayback();
    hardEngine.submitMove(SAMPLE_SEQ[0], 100);
    hardEngine.submitMove(SAMPLE_SEQ[1], 500);

    const timeout1 = hardEngine.expireMoveTimer();
    expect(timeout1).toEqual({ accepted: true, outcome: 'wrong', stepIndex: 2 });
    expect(hardEngine.getSnapshot().phase).toBe('attempt_failed');
    expect(hardEngine.getSnapshot().lastWrongStep).toBe(2);
    expect(hardEngine.getSnapshot().attempts).toEqual([
      { reached: 2, won: false, timedOut: true },
    ]);

    // Late timer expiry after winning move 10 must be ignored and preserve won state
    hardEngine.startAttempt();
    hardEngine.finishPlayback();
    for (let i = 0; i < SAMPLE_SEQ.length; i += 1) {
      hardEngine.submitMove(SAMPLE_SEQ[i], 2000 + i * 200);
    }
    expect(hardEngine.getSnapshot().phase).toBe('won');
    expect(hardEngine.expireMoveTimer()).toEqual({
      accepted: false,
      outcome: 'ignored',
      stepIndex: 10,
    });
    expect(hardEngine.getSnapshot().phase).toBe('won');
    expect(hardEngine.getSnapshot().attempts).toHaveLength(2);
  });

  it('transitions to lost when expireMoveTimer happens on the final attempt', () => {
    const engine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
      maxAttempts: 1,
    });
    engine.setHardMode(true);
    engine.startAttempt();
    engine.finishPlayback();
    engine.submitMove(SAMPLE_SEQ[0], 100);

    const timeout = engine.expireMoveTimer();
    expect(timeout).toEqual({ accepted: true, outcome: 'lost', stepIndex: 1 });
    expect(engine.getSnapshot().phase).toBe('lost');
    expect(engine.getSnapshot().attempts).toEqual([
      { reached: 1, won: false, timedOut: true },
    ]);
  });

  it('hydrates in-progress daily state, ignores stale dates, and preserves daily state across practice switches', () => {
    const engine = createGameEngine({
      dateStr: '29/12/2026',
      puzzleNumber: 1,
      dailySequence: SAMPLE_SEQ,
      practiceGenerator: () => ALT_SEQ,
    });

    // Stale date is ignored
    const stale: DailyRunState = {
      dateStr: '28/12/2026',
      hardMode: true,
      attempts: [{ reached: 5, won: false }],
      status: 'in_progress',
      winTimeMs: null,
    };
    engine.hydrateDaily(stale);
    expect(engine.getSnapshot().attempts).toEqual([]);
    expect(engine.getSnapshot().phase).toBe('idle');

    // Valid Attempt 3 in-progress state
    const saved: DailyRunState = {
      dateStr: '29/12/2026',
      hardMode: true,
      attempts: [
        { reached: 2, won: false },
        { reached: 6, won: false, timedOut: true },
      ],
      status: 'in_progress',
      winTimeMs: null,
    };
    engine.hydrateDaily(saved);

    const dailySnap = engine.getSnapshot();
    expect(dailySnap.phase).toBe('attempt_failed');
    expect(dailySnap.hardMode).toBe(true);
    expect(dailySnap.hardModeLocked).toBe(true);
    expect(dailySnap.attemptIndex).toBe(2);
    expect(dailySnap.attempts).toEqual(saved.attempts);

    // Switch to practice, play and fail, then switch back to daily
    engine.switchMode('practice');
    expect(engine.getSnapshot().mode).toBe('practice');
    expect(engine.getSnapshot().sequence).toEqual(ALT_SEQ);
    expect(engine.getSnapshot().attempts).toEqual([]);
    engine.startAttempt();
    engine.finishPlayback();
    engine.submitMove(wrongMoveFor(ALT_SEQ[0]), 100);
    expect(engine.getSnapshot().attempts).toHaveLength(1);

    // toDailyRunState still returns the daily run state even while in practice mode
    expect(engine.toDailyRunState()).toEqual(saved);

    // Switching back to daily restores daily state untouched
    engine.switchMode('daily');
    const restoredDaily = engine.getSnapshot();
    expect(restoredDaily.mode).toBe('daily');
    expect(restoredDaily.phase).toBe('attempt_failed');
    expect(restoredDaily.attempts).toEqual(saved.attempts);
    expect(restoredDaily.hardModeLocked).toBe(true);
  });
});
