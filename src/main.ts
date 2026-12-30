import './styles/hardware.css';
import './styles/modals.css';

import { createAnalyticsTracker } from './analytics/tracker.ts';
import { createA11yFeedback } from './audio/a11y.ts';
import { createSynth } from './audio/synth.ts';
import { APP_CONFIG } from './config.ts';
import { createGameEngine, type GameSnapshot } from './engine/game.ts';
import { formatLocalDate } from './engine/sequence.ts';
import type { A11ySettings, GameMode, GamePhase, Move } from './engine/types.ts';
import { createStorage } from './storage/store.ts';
import { bindHardwareControls } from './ui/controls.ts';
import {
  formatFidgetCallout,
  formatMoveCallout,
  mountDeck,
} from './ui/deck.ts';
import { createModalManager } from './ui/modals.ts';

const SLOW_PLAYBACK_STEP_MS = 950;
const SLOW_PLAYBACK_ACTIVE_MS = 600;
const PLAYBACK_LEAD_IN_MS = 220;
const HARD_URGENT_THRESHOLD_MS = 500;
const AUTO_RESULTS_DELAY_MS = 650;
const FIDGET_FLASH_MS = 220;

export function isFidgetPhase(phase: GamePhase): boolean {
  return phase === 'idle';
}

function detectPrefersReducedMotion(): boolean {
  try {
    return Boolean(
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    );
  } catch {
    return false;
  }
}

export function mountBopApp(container: HTMLElement): () => void {

  const today = formatLocalDate();
  const store = createStorage();
  const analytics = createAnalyticsTracker(APP_CONFIG.analytics);
  analytics.init();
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
  let autoStatsTimer: number | null = null;

  function cancelAutoStatsTimer(): void {
    if (autoStatsTimer !== null) {
      window.clearTimeout(autoStatsTimer);
      autoStatsTimer = null;
    }
  }

  function getDailySnapshotForStats(): GameSnapshot {
    const snap = engine.getSnapshot();
    if (snap.mode === 'daily') {
      return snap;
    }

    const daily = engine.toDailyRunState();
    const phase =
      daily.status === 'won'
        ? 'won'
        : daily.status === 'lost'
          ? 'lost'
          : daily.status === 'in_progress' && daily.attempts.length > 0
            ? 'attempt_failed'
            : 'idle';

    return {
      mode: 'daily',
      dateStr: daily.dateStr,
      puzzleNumber: snap.puzzleNumber,
      sequence: snap.sequence,
      phase,
      hardMode: daily.hardMode,
      hardModeLocked: daily.status !== 'idle' || daily.attempts.length > 0,
      attemptIndex: daily.attempts.length,
      stepIndex: daily.status === 'won' ? APP_CONFIG.sequenceLength : 0,
      attempts: daily.attempts,
      winTimeMs: daily.winTimeMs,
      lastWrongStep: null,
    };
  }

  function openStatsModal(): void {
    cancelAutoStatsTimer();
    modals.openStats(getDailySnapshotForStats(), store.loadStats());
  }

  function scheduleDailyResultsModal(): void {
    cancelAutoStatsTimer();
    autoStatsTimer = window.setTimeout(() => {
      autoStatsTimer = null;
      if (!modals.isOpen() && engine.getSnapshot().mode === 'daily') {
        openStatsModal();
      }
    }, AUTO_RESULTS_DELAY_MS);
  }

  function switchGameMode(mode: GameMode): void {
    const current = engine.getSnapshot();
    if (current.mode === mode) {
      return;
    }
    synth.unlock();
    cancelAutoStatsTimer();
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
  }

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
        analytics.track('daily-loss');
        store.recordDailyCompletion({
          dateStr: snap.dateStr,
          won: false,
          attemptCount: snap.attempts.length,
        });
        scheduleDailyResultsModal();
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

    const beforeAttempts = engine.getSnapshot().attempts.length;
    if (!engine.startAttempt(Date.now())) {
      renderAll();
      return;
    }

    persistDailyIfNeeded();
    const snap = engine.getSnapshot();
    if (snap.mode === 'daily' && beforeAttempts === 0) {
      analytics.track('daily-start');
      if (snap.hardMode) {
        analytics.track('daily-hard-start');
      }
    }
    const token = playbackToken;
    const stepMs = a11y.slowPlayback
      ? SLOW_PLAYBACK_STEP_MS
      : APP_CONFIG.playbackStepMs;
    const activeMs = a11y.slowPlayback
      ? SLOW_PLAYBACK_ACTIVE_MS
      : APP_CONFIG.playbackActiveMs;

    renderAll();
    deck.clearLcdNotice();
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
        openStatsModal();
      }
    }
  }

  function handleMoveInput(move: Move): void {
    const before = engine.getSnapshot();
    if (isFidgetPhase(before.phase)) {
      if (modals.isOpen()) {
        return;
      }
      synth.unlock();
      synth.playMove(move);
      a11yFeedback.vibrateMove(move);
      a11yFeedback.speakMove(move);
      deck.flashMove(move, FIDGET_FLASH_MS, formatFidgetCallout(move));
      deck.setLcdNotice('TEST MODE · PRESS START WHEN READY');
      return;
    }

    synth.unlock();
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
        analytics.track('daily-win');
        store.recordDailyCompletion({
          dateStr: snap.dateStr,
          won: true,
          attemptCount: snap.attempts.length,
        });
        scheduleDailyResultsModal();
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
        analytics.track('daily-loss');
        store.recordDailyCompletion({
          dateStr: snap.dateStr,
          won: false,
          attemptCount: snap.attempts.length,
        });
        scheduleDailyResultsModal();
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

  const modals = createModalManager(document.body, {
    store,
    feedbackConfig: APP_CONFIG.feedback,
    deployUrl: APP_CONFIG.deployUrl,
    onNotice(text: string): void {
      deck.setLcdNotice(text);
      deck.announceSr(text);
    },
    onShareCopy(): void {
      analytics.track('share-copy');
    },
    onPlayPractice(): void {
      switchGameMode('practice');
    },
  });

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

    onSwitchMode: switchGameMode,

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

    onOpenHelp(): void {
      cancelAutoStatsTimer();
      modals.openHelp();
    },
    onOpenStats: openStatsModal,
    onOpenFeature(): void {
      cancelAutoStatsTimer();
      analytics.track('feature-idea-open');
      modals.openFeature();
    },
  });

  const unbindControls = bindHardwareControls({
    root: deck.root,
    onMove: handleMoveInput,
    onPrimaryAction: handlePrimaryAction,
    isInputBlocked: () =>
      modals.isOpen() || engine.getSnapshot().phase === 'watching',
    isGamePlaying: () => {
      const phase = engine.getSnapshot().phase;
      return phase === 'playing' || isFidgetPhase(phase);
    },
    debounceMs: APP_CONFIG.debounceMs,
  });

  renderAll();

  return () => {
    cancelAutoStatsTimer();
    clearPlaybackTimers();
    stopHardTimer();
    unbindControls();
    modals.destroy();
  };
}

function boot(): void {
  const container = document.getElementById('app');
  if (!container) {
    return;
  }
  mountBopApp(container);
}

boot();
