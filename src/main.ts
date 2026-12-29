import './styles/hardware.css';

import { createA11yFeedback } from './audio/a11y.ts';
import { createSynth } from './audio/synth.ts';
import { APP_CONFIG } from './config.ts';
import { createGameEngine } from './engine/game.ts';
import { formatLocalDate } from './engine/sequence.ts';
import type { A11ySettings, GameMode, Move } from './engine/types.ts';
import { createStorage } from './storage/store.ts';
import { bindHardwareControls } from './ui/controls.ts';
import { formatMoveCallout, mountDeck } from './ui/deck.ts';

const SLOW_PLAYBACK_STEP_MS = 950;
const SLOW_PLAYBACK_ACTIVE_MS = 600;
const PLAYBACK_LEAD_IN_MS = 220;
const HARD_URGENT_THRESHOLD_MS = 500;

function detectPrefersReducedMotion(): boolean {
  try {
    return Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

function boot(): void {
  const container = document.getElementById('app');
  if (!container) {
    return;
  }

  const today = formatLocalDate();
  const store = createStorage();
  const prefersReducedMotion = detectPrefersReducedMotion();

  let a11y: A11ySettings = store.loadA11y(prefersReducedMotion);
  let muted = store.loadMuted();

  const engine = createGameEngine({ dateStr: today });
  const savedDaily = store.loadDaily(today);
  if (savedDaily) {
    engine.hydrateDaily(savedDaily);
  }

  const synth = createSynth({ muted });
  const a11yFeedback = createA11yFeedback({ settings: a11y });

  let activePlaybackStep: number | null = null;
  let activePlaybackMove: Move | null = null;
  let playbackToken = 0;
  let playbackTimers: number[] = [];

  let hardRafId: number | null = null;
  let hardDeadlineMs = 0;
  let hardTickPlayed = false;

  function persistDailyIfNeeded(): void {
    const snap = engine.getSnapshot();
    if (snap.mode === 'daily') {
      store.saveDaily(engine.toDailyRunState());
    }
  }

  function clearPlaybackTimers(): void {
    playbackToken += 1;
    for (const id of playbackTimers) {
      window.clearTimeout(id);
    }
    playbackTimers = [];
    activePlaybackStep = null;
    activePlaybackMove = null;
    a11yFeedback.stopSpeech();
  }

  function stopHardTimer(): void {
    if (hardRafId !== null) {
      window.cancelAnimationFrame(hardRafId);
      hardRafId = null;
    }
    hardTickPlayed = false;
    deck.setTimerProgress(null, false);
  }

  function renderAll(): void {
    deck.render(engine.getSnapshot(), {
      muted,
      a11y,
      activePlaybackStep,
      activePlaybackMove,
    });
  }

  function handleHardTimeout(): void {
    stopHardTimer();
    const result = engine.expireMoveTimer();
    if (!result.accepted) {
      return;
    }

    synth.playError();
    a11yFeedback.vibrateError();
    deck.flashError();
    persistDailyIfNeeded();

    const snap = engine.getSnapshot();
    if (result.outcome === 'lost') {
      if (snap.mode === 'daily') {
        store.recordDailyCompletion({
          dateStr: snap.dateStr,
          won: false,
          attemptCount: snap.attempts.length,
        });
      }
      a11yFeedback.speakStatus('Time up. Out of attempts.');
      deck.announceSr('Time up. Out of attempts.');
    } else {
      a11yFeedback.speakStatus('Time up. Press replay to try again.');
      deck.announceSr('Time up. Press replay to try again.');
    }

    renderAll();
  }

  function startHardMoveTimer(): void {
    stopHardTimer();
    const snap = engine.getSnapshot();
    if (snap.phase !== 'playing' || !snap.hardMode) {
      return;
    }

    const totalMs = APP_CONFIG.hardMoveMs;
    hardDeadlineMs = performance.now() + totalMs;
    hardTickPlayed = false;
    deck.setTimerProgress(1, false);

    const frame = (nowMs: number): void => {
      const current = engine.getSnapshot();
      if (current.phase !== 'playing' || !current.hardMode) {
        stopHardTimer();
        return;
      }

      const remaining = hardDeadlineMs - nowMs;
      if (remaining <= 0) {
        handleHardTimeout();
        return;
      }

      const urgent = remaining <= HARD_URGENT_THRESHOLD_MS;
      if (urgent && !hardTickPlayed) {
        hardTickPlayed = true;
        synth.playTick();
      }

      deck.setTimerProgress(remaining / totalMs, urgent);
      hardRafId = window.requestAnimationFrame(frame);
    };

    hardRafId = window.requestAnimationFrame(frame);
  }

  function startAttemptPlayback(): void {
    synth.unlock();
    clearPlaybackTimers();
    stopHardTimer();

    if (!engine.startAttempt(Date.now())) {
      renderAll();
      return;
    }

    persistDailyIfNeeded();
    const snap = engine.getSnapshot();
    const token = playbackToken;
    const stepMs = a11y.slowPlayback
      ? SLOW_PLAYBACK_STEP_MS
      : APP_CONFIG.playbackStepMs;
    const activeMs = a11y.slowPlayback
      ? SLOW_PLAYBACK_ACTIVE_MS
      : APP_CONFIG.playbackActiveMs;

    renderAll();
    deck.announceSr(
      `Attempt ${snap.attempts.length + 1} of ${APP_CONFIG.maxAttempts}. Watch the 10-move combo.`
    );

    snap.sequence.forEach((move, index) => {
      const id = window.setTimeout(() => {
        if (token !== playbackToken) {
          return;
        }
        activePlaybackStep = index;
        activePlaybackMove = move;
        renderAll();
        deck.flashMove(move, activeMs, formatMoveCallout(index + 1, move));
        synth.playMove(move);
        a11yFeedback.speakMove(move);
        a11yFeedback.vibrateMove(move);
      }, PLAYBACK_LEAD_IN_MS + index * stepMs);
      playbackTimers.push(id);
    });

    const endDelay =
      PLAYBACK_LEAD_IN_MS +
      Math.max(0, snap.sequence.length - 1) * stepMs +
      activeMs +
      140;

    const finishId = window.setTimeout(() => {
      if (token !== playbackToken) {
        return;
      }
      activePlaybackStep = null;
      activePlaybackMove = null;
      engine.finishPlayback();
      persistDailyIfNeeded();
      renderAll();
      deck.announceSr('Your turn. Repeat the 10-move combo.');
      a11yFeedback.speakStatus('Your turn');
      startHardMoveTimer();
    }, endDelay);
    playbackTimers.push(finishId);
  }

  function handlePrimaryAction(): void {
    synth.unlock();
    const snap = engine.getSnapshot();

    if (snap.phase === 'idle' || snap.phase === 'attempt_failed') {
      startAttemptPlayback();
      return;
    }

    if (snap.phase === 'won' || snap.phase === 'lost') {
      if (snap.mode === 'practice') {
        clearPlaybackTimers();
        stopHardTimer();
        engine.resetPractice();
        startAttemptPlayback();
      } else {
        openStatsNotice();
      }
    }
  }

  function handleMoveInput(move: Move): void {
    synth.unlock();
    const before = engine.getSnapshot();
    if (before.phase !== 'playing') {
      return;
    }

    const result = engine.submitMove(move, Date.now());
    if (!result.accepted) {
      return;
    }

    if (result.outcome === 'correct') {
      deck.flashMove(move, 200, formatMoveCallout(result.stepIndex, move));
      synth.playMove(move);
      a11yFeedback.vibrateMove(move);
      renderAll();
      startHardMoveTimer();
      return;
    }

    stopHardTimer();

    if (result.outcome === 'won') {
      deck.flashMove(move, 260, formatMoveCallout(result.stepIndex, move));
      synth.playMove(move);
      window.setTimeout(() => synth.playWin(), 110);
      a11yFeedback.vibrateWin();
      persistDailyIfNeeded();

      const snap = engine.getSnapshot();
      if (snap.mode === 'daily') {
        store.recordDailyCompletion({
          dateStr: snap.dateStr,
          won: true,
          attemptCount: snap.attempts.length,
        });
      }

      renderAll();
      a11yFeedback.speakStatus('Combo cleared!');
      deck.announceSr(
        `Combo cleared in ${snap.attempts.length} of ${APP_CONFIG.maxAttempts} attempts!`
      );
      return;
    }

    // Wrong move or final loss
    deck.flashMove(move, 220, formatMoveCallout(result.stepIndex + 1, move));
    synth.playError();
    a11yFeedback.vibrateError();
    deck.flashError();
    persistDailyIfNeeded();

    const snap = engine.getSnapshot();
    if (result.outcome === 'lost') {
      if (snap.mode === 'daily') {
        store.recordDailyCompletion({
          dateStr: snap.dateStr,
          won: false,
          attemptCount: snap.attempts.length,
        });
      }
      a11yFeedback.speakStatus('Out of attempts.');
      deck.announceSr('Out of attempts. Daily run complete.');
    } else {
      a11yFeedback.speakStatus('Wrong move. Press replay to try again.');
      deck.announceSr(
        `Wrong move at step ${result.stepIndex + 1}. Press replay to try again.`
      );
    }

    renderAll();
  }

  function openHelpNotice(): void {
    deck.setLcdNotice('HELP: WATCH 10 MOVES · REPEAT IN 5 TRIES · [R] START');
    deck.announceSr(
      'How to play: Watch the 10-move synth combo, then repeat it with taps, drags, or keyboard shortcuts in up to 5 attempts.'
    );
  }

  function openStatsNotice(): void {
    const stats = store.loadStats();
    const rate =
      stats.played > 0 ? Math.round((stats.won / stats.played) * 100) : 0;
    deck.setLcdNotice(
      `STATS: ${stats.won}/${stats.played} (${rate}%) · STREAK ${stats.currentStreak} · MAX ${stats.maxStreak}`
    );
    deck.announceSr(
      `Stats: ${stats.won} won out of ${stats.played} played. Current streak ${stats.currentStreak}. Max streak ${stats.maxStreak}.`
    );
  }

  function openFeatureNotice(): void {
    deck.setLcdNotice('FEATURE BOARD · LOCAL IDEAS DRAWER COMING NEXT');
    deck.announceSr('Feature ideas drawer will open here in the next update.');
  }

  const deck = mountDeck(container, {
    onPrimaryAction: handlePrimaryAction,

    onToggleHardMode(enabled: boolean): void {
      synth.unlock();
      if (engine.setHardMode(enabled)) {
        persistDailyIfNeeded();
        deck.setLcdNotice(
          enabled
            ? 'HARD MODE ON · 2.0s PER MOVE'
            : 'NORMAL MODE · NO MOVE TIMER'
        );
        deck.announceSr(
          enabled
            ? 'Hard mode enabled: 2 seconds per move.'
            : 'Hard mode disabled.'
        );
        renderAll();
      } else {
        deck.setLcdNotice('HARD MODE LOCKED AFTER ATTEMPT 1');
      }
    },

    onSwitchMode(mode: GameMode): void {
      const current = engine.getSnapshot();
      if (current.mode === mode) {
        return;
      }
      synth.unlock();
      clearPlaybackTimers();
      stopHardTimer();
      if (current.mode === 'daily' && current.phase === 'watching') {
        engine.hydrateDaily(engine.toDailyRunState());
      }
      engine.switchMode(mode);
      renderAll();
      const nextSnap = engine.getSnapshot();
      if (nextSnap.phase === 'playing' && nextSnap.hardMode) {
        startHardMoveTimer();
      }
      deck.setLcdNotice(
        mode === 'daily'
          ? `DAILY PUZZLE #${nextSnap.puzzleNumber} READY`
          : 'PRACTICE MODE · UNLIMITED COMBOS'
      );
      deck.announceSr(
        mode === 'daily' ? 'Switched to Daily mode.' : 'Switched to Practice mode.'
      );
    },

    onToggleMute(): void {
      muted = !muted;
      synth.setMuted(muted);
      if (!muted) {
        synth.unlock();
      }
      store.saveMuted(muted);
      renderAll();
      deck.setLcdNotice(muted ? 'SYNTH AUDIO MUTED' : 'SYNTH AUDIO ON');
      deck.announceSr(muted ? 'Audio muted.' : 'Audio unmuted.');
    },

    onUpdateA11y(next: A11ySettings): void {
      a11y = { ...next };
      store.saveA11y(a11y);
      a11yFeedback.setSettings(a11y);
      if (!a11y.voiceCallouts) {
        a11yFeedback.stopSpeech();
      }
      renderAll();
      deck.setLcdNotice('ACCESSIBILITY SETTINGS SAVED');
    },

    onOpenHelp: openHelpNotice,
    onOpenStats: openStatsNotice,
    onOpenFeature: openFeatureNotice,
  });

  bindHardwareControls({
    root: deck.root,
    onMove: handleMoveInput,
    onPrimaryAction: handlePrimaryAction,
    isInputBlocked: () => engine.getSnapshot().phase === 'watching',
    isGamePlaying: () => engine.getSnapshot().phase === 'playing',
    debounceMs: APP_CONFIG.debounceMs,
  });

  renderAll();
}

boot();
