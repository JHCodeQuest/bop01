import { APP_CONFIG } from '../config.ts';
import type { AttemptRecord } from './types.ts';

export interface ShareCardInput {
  appName?: string;
  puzzleNumber: number;
  attempts: readonly AttemptRecord[];
  sequenceLength: number;
  maxAttempts?: number;
  won: boolean;
  hardMode: boolean;
  winTimeMs: number | null;
  url?: string;
}

/**
 * Formats a single attempt row into spoiler-free Wordle-style emoji squares.
 */
export function formatAttemptRow(
  attempt: AttemptRecord,
  sequenceLength: number,
): string {
  const length = Math.max(0, sequenceLength);
  const reached = Math.max(0, Math.min(length, attempt.reached));

  if (attempt.won) {
    return '🟩'.repeat(length);
  }

  return (
    '🟩'.repeat(reached) +
    '🟥' +
    '⬜'.repeat(Math.max(0, length - reached - 1))
  );
}

/**
 * Formats a spoiler-free shareable summary card for a completed BOP//01 run.
 */
export function formatShareCard(input: ShareCardInput): string {
  const appName = input.appName ?? APP_CONFIG.appName;
  const maxAttempts = input.maxAttempts ?? APP_CONFIG.maxAttempts;
  const { puzzleNumber, attempts, sequenceLength, won, hardMode, winTimeMs, url } =
    input;

  let header: string;
  if (won && !hardMode) {
    const timeSuffix =
      winTimeMs != null ? ` ${(winTimeMs / 1000).toFixed(1)}s` : '';
    header = `${appName} #${puzzleNumber} — ${attempts.length}/${maxAttempts} ⚡${timeSuffix}`;
  } else if (won && hardMode) {
    const hardTimeSuffix =
      winTimeMs != null ? ` · ${(winTimeMs / 1000).toFixed(1)}s` : '';
    header = `${appName} #${puzzleNumber} — ${attempts.length}/${maxAttempts} 🔥 HARD${hardTimeSuffix}`;
  } else if (!won && hardMode) {
    header = `${appName} #${puzzleNumber} — X/${maxAttempts} 🔥 HARD`;
  } else {
    header = `${appName} #${puzzleNumber} — X/${maxAttempts}`;
  }

  const rows = attempts.map((attempt) =>
    formatAttemptRow(attempt, sequenceLength),
  );
  const lines = [header, ...rows];

  const trimmedUrl = url?.trim();
  if (trimmedUrl) {
    lines.push(trimmedUrl);
  }

  return lines.join('\n');
}
