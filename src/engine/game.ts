import { APP_CONFIG } from '../config.ts';
import {
  generateDailySequence,
  generatePracticeSequence,
  getPuzzleNumber,
} from './sequence.ts';
import type {
  AttemptRecord,
  DailyRunState,
  GameMode,
  GamePhase,
  Move,
} from './types.ts';

export interface GameSnapshot {
  mode: GameMode;
  dateStr: string;
  puzzleNumber: number;
  sequence: readonly Move[];
  phase: GamePhase;
  hardMode: boolean;
  hardModeLocked: boolean;
  attemptIndex: number; // 0-based count of completed attempts (0..maxAttempts)
  stepIndex: number; // 0-based current expected move during playing (0..sequence.length)
  attempts: readonly AttemptRecord[];
  winTimeMs: number | null;
  lastWrongStep: number | null;
}

export interface MoveResult {
  accepted: boolean;
  outcome: 'ignored' | 'correct' | 'wrong' | 'won' | 'lost';
  stepIndex: number;
}

export interface GameEngineOptions {
  dateStr: string;
  puzzleNumber?: number;
  dailySequence?: Move[];
  maxAttempts?: number;
  practiceGenerator?: () => Move[];
}

export interface GameEngine {
  getSnapshot(): GameSnapshot;
  setHardMode(enabled: boolean): boolean;
  startAttempt(nowMs?: number): boolean;
  finishPlayback(): boolean;
  submitMove(move: Move, nowMs?: number): MoveResult;
  expireMoveTimer(): MoveResult;
  hydrateDaily(saved: DailyRunState): void;
  toDailyRunState(): DailyRunState;
  switchMode(mode: GameMode, nextSequence?: Move[]): void;
  resetPractice(nextSequence?: Move[]): void;
}

interface RunState {
  sequence: Move[];
  phase: GamePhase;
  hardMode: boolean;
  hardModeLocked: boolean;
  stepIndex: number;
  attempts: AttemptRecord[];
  winTimeMs: number | null;
  lastWrongStep: number | null;
  attemptStartMs: number | null;
}

function createRunState(sequence: Move[], hardMode: boolean): RunState {
  return {
    sequence: [...sequence],
    phase: 'idle',
    hardMode,
    hardModeLocked: false,
    stepIndex: 0,
    attempts: [],
    winTimeMs: null,
    lastWrongStep: null,
    attemptStartMs: null,
  };
}

/**
 * Creates a pure, clock-injectable state machine for BOP//01 daily and practice runs.
 */
export function createGameEngine(options: GameEngineOptions): GameEngine {
  const dailyDateStr = options.dateStr;
  const puzzleNumber = options.puzzleNumber ?? getPuzzleNumber(dailyDateStr);
  const maxAttempts = options.maxAttempts ?? APP_CONFIG.maxAttempts;
  const practiceGenerator =
    options.practiceGenerator ?? (() => generatePracticeSequence());

  const dailyRun = createRunState(
    options.dailySequence ?? generateDailySequence(dailyDateStr),
    false,
  );
  let practiceRun = createRunState([], false);
  let mode: GameMode = 'daily';

  const getActiveRun = (): RunState => (mode === 'daily' ? dailyRun : practiceRun);

  const failActiveAttempt = (run: RunState, timedOut = false): MoveResult => {
    const failedStep = run.stepIndex;
    run.lastWrongStep = failedStep;
    const record: AttemptRecord = timedOut
      ? { reached: failedStep, won: false, timedOut: true }
      : { reached: failedStep, won: false };
    run.attempts.push(record);

    const isLoss = run.attempts.length >= maxAttempts;
    run.phase = isLoss ? 'lost' : 'attempt_failed';
    return {
      accepted: true,
      outcome: isLoss ? 'lost' : 'wrong',
      stepIndex: failedStep,
    };
  };

  return {
    getSnapshot(): GameSnapshot {
      const run = getActiveRun();
      return {
        mode,
        dateStr: dailyDateStr,
        puzzleNumber,
        sequence: [...run.sequence],
        phase: run.phase,
        hardMode: run.hardMode,
        hardModeLocked: mode === 'daily' ? dailyRun.hardModeLocked : false,
        attemptIndex: run.attempts.length,
        stepIndex: run.stepIndex,
        attempts: run.attempts.map((attempt) => ({ ...attempt })),
        winTimeMs: run.winTimeMs,
        lastWrongStep: run.lastWrongStep,
      };
    },

    setHardMode(enabled: boolean): boolean {
      const run = getActiveRun();
      if (run.phase === 'watching' || run.phase === 'playing') {
        return false;
      }
      if (mode === 'daily' && dailyRun.hardModeLocked) {
        return false;
      }
      run.hardMode = enabled;
      return true;
    },

    startAttempt(_nowMs?: number): boolean {
      const run = getActiveRun();
      const canStart =
        (run.phase === 'idle' || run.phase === 'attempt_failed') &&
        run.attempts.length < maxAttempts;
      if (!canStart) {
        return false;
      }

      run.phase = 'watching';
      run.stepIndex = 0;
      run.lastWrongStep = null;
      run.attemptStartMs = null;

      if (mode === 'daily') {
        dailyRun.hardModeLocked = true;
      }
      return true;
    },

    finishPlayback(): boolean {
      const run = getActiveRun();
      if (run.phase !== 'watching') {
        return false;
      }
      run.phase = 'playing';
      run.stepIndex = 0;
      return true;
    },

    submitMove(move: Move, nowMs: number = Date.now()): MoveResult {
      const run = getActiveRun();
      if (run.phase !== 'playing') {
        return { accepted: false, outcome: 'ignored', stepIndex: run.stepIndex };
      }

      if (run.stepIndex === 0) {
        run.attemptStartMs = nowMs;
      }

      if (move !== run.sequence[run.stepIndex]) {
        return failActiveAttempt(run, false);
      }

      run.stepIndex += 1;
      if (run.stepIndex === run.sequence.length) {
        const startMs = run.attemptStartMs ?? nowMs;
        run.winTimeMs = Math.max(0, nowMs - startMs);
        run.attempts.push({ reached: run.sequence.length, won: true });
        run.phase = 'won';
        return { accepted: true, outcome: 'won', stepIndex: run.stepIndex };
      }

      return { accepted: true, outcome: 'correct', stepIndex: run.stepIndex };
    },

    expireMoveTimer(): MoveResult {
      const run = getActiveRun();
      if (run.phase !== 'playing' || !run.hardMode) {
        return { accepted: false, outcome: 'ignored', stepIndex: run.stepIndex };
      }
      return failActiveAttempt(run, true);
    },

    hydrateDaily(saved: DailyRunState): void {
      if (saved.dateStr !== dailyDateStr) {
        return;
      }

      dailyRun.hardMode = saved.hardMode;
      dailyRun.attempts = saved.attempts.map((attempt) => ({ ...attempt }));
      dailyRun.winTimeMs = saved.winTimeMs;
      dailyRun.hardModeLocked =
        saved.status !== 'idle' || saved.attempts.length > 0;
      dailyRun.lastWrongStep = null;
      dailyRun.attemptStartMs = null;

      if (saved.status === 'won') {
        dailyRun.phase = 'won';
        dailyRun.stepIndex = dailyRun.sequence.length;
      } else if (saved.status === 'lost') {
        dailyRun.phase = 'lost';
        dailyRun.stepIndex = 0;
      } else if (saved.status === 'in_progress' && saved.attempts.length > 0) {
        dailyRun.phase = 'attempt_failed';
        dailyRun.stepIndex = 0;
      } else {
        dailyRun.phase = 'idle';
        dailyRun.stepIndex = 0;
      }
    },

    toDailyRunState(): DailyRunState {
      let status: DailyRunState['status'];
      if (dailyRun.phase === 'won') {
        status = 'won';
      } else if (dailyRun.phase === 'lost') {
        status = 'lost';
      } else if (
        dailyRun.phase === 'idle' &&
        !dailyRun.hardModeLocked &&
        dailyRun.attempts.length === 0
      ) {
        status = 'idle';
      } else {
        status = 'in_progress';
      }

      return {
        dateStr: dailyDateStr,
        hardMode: dailyRun.hardMode,
        attempts: dailyRun.attempts.map((attempt) => ({ ...attempt })),
        status,
        winTimeMs: dailyRun.winTimeMs,
      };
    },

    switchMode(nextMode: GameMode, nextSequence?: Move[]): void {
      if (nextMode === 'practice') {
        if (mode !== 'practice' || nextSequence !== undefined) {
          practiceRun = createRunState(
            nextSequence ?? practiceGenerator(),
            practiceRun.hardMode,
          );
        }
        mode = 'practice';
        return;
      }
      mode = 'daily';
    },

    resetPractice(nextSequence?: Move[]): void {
      practiceRun = createRunState(
        nextSequence ?? practiceGenerator(),
        practiceRun.hardMode,
      );
    },
  };
}
