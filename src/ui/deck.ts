import { APP_CONFIG } from '../config.ts';
import type { GameSnapshot } from '../engine/game.ts';
import type { A11ySettings, GameMode, Move } from '../engine/types.ts';

export interface DeckCallbacks {
  onPrimaryAction: () => void;
  onToggleHardMode: (enabled: boolean) => void;
  onSwitchMode: (mode: GameMode) => void;
  onToggleMute: () => void;
  onUpdateA11y: (next: A11ySettings) => void;
  onOpenHelp: () => void;
  onOpenStats: () => void;
  onOpenFeature: () => void;
}

export interface DeckUiState {
  muted: boolean;
  a11y: A11ySettings;
  a11yOpen?: boolean;
  activePlaybackStep?: number | null;
  activePlaybackMove?: Move | null;
}

export interface DeckView {
  root: HTMLElement;
  render(snapshot: GameSnapshot, uiState: DeckUiState): void;
  flashMove(move: Move, durationMs: number, stepLabel?: string): void;
  flashError(): void;
  setTimerProgress(ratio: number | null, urgent?: boolean): void;
  setLcdNotice(text: string): void;
  clearLcdNotice(): void;
  announceSr(text: string): void;
}

const MOVE_META: Record<Move, { label: string; symbol: string }> = {
  bop: { label: 'BOP', symbol: '●' },
  twist: { label: 'TWIST', symbol: '↻' },
  pull: { label: 'PULL', symbol: '↓' },
  flick: { label: 'FLICK', symbol: '↔' },
};

const A11Y_TOGGLE_ITEMS: ReadonlyArray<{
  key: keyof A11ySettings;
  label: string;
}> = [
  { key: 'voiceCallouts', label: 'VOICE CALLOUTS' },
  { key: 'highContrast', label: 'HIGH CONTRAST' },
  { key: 'slowPlayback', label: 'SLOW SPEED (0.7×)' },
  { key: 'haptics', label: 'HAPTICS' },
  { key: 'reducedMotion', label: 'REDUCED MOTION' },
];

export function formatMoveCallout(stepNumber: number, move: Move): string {
  const padded = String(Math.max(1, stepNumber)).padStart(2, '0');
  const meta = MOVE_META[move];
  return `${padded} · ${meta.label} ${meta.symbol}`;
}

export function formatFidgetCallout(move: Move): string {
  const meta = MOVE_META[move];
  return `TEST · ${meta.label} ${meta.symbol}`;
}

function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

function hasAnyCustomA11yActive(a11y: A11ySettings): boolean {
  return (
    a11y.voiceCallouts ||
    a11y.highContrast ||
    a11y.slowPlayback ||
    a11y.reducedMotion
  );
}

function buildDeckMarkup(): string {
  const leds = Array.from({ length: APP_CONFIG.sequenceLength }, (_, i) => {
    const num = String(i + 1).padStart(2, '0');
    return `<span class="led-cell" data-led="${i}" data-state="idle" aria-label="Step ${num}">·</span>`;
  }).join('');

  const pips = Array.from({ length: APP_CONFIG.maxAttempts }, (_, i) => {
    return `<span class="attempt-pip" data-pip="${i}" data-result="empty"></span>`;
  }).join('');

  const a11ySwitches = A11Y_TOGGLE_ITEMS.map(
    (item) => `
      <button
        type="button"
        class="a11y-toggle"
        role="switch"
        aria-checked="false"
        data-a11y-key="${item.key}"
      >
        <span class="a11y-toggle-label">${item.label}</span>
        <span class="a11y-pill" aria-hidden="true"></span>
      </button>
    `
  ).join('');

  return `
    <section class="hardware-deck" aria-label="BOP//01 Pocket Synth Hardware Unit">
      <header class="deck-header">
        <div class="deck-brand-row">
          <div class="deck-brand">
            <h1 class="brand-wordmark">BOP<span class="brand-slash">//</span>01</h1>
            <span class="brand-meta" data-role="brand-meta">#1 · ${APP_CONFIG.epochDate}</span>
          </div>
          <div class="mode-switch" role="group" aria-label="Game Mode">
            <button type="button" class="mode-btn" data-mode="daily" aria-pressed="true">DAILY</button>
            <button type="button" class="mode-btn" data-mode="practice" aria-pressed="false">PRACTICE</button>
          </div>
        </div>

        <div class="deck-utility-row">
          <button type="button" class="util-btn" data-action="help" aria-label="How to Play">?</button>
          <button type="button" class="util-btn" data-action="stats" aria-label="Stats">STATS</button>
          <button type="button" class="util-btn" data-action="a11y" aria-expanded="false" aria-controls="bop-a11y-drawer">
            <span class="util-led" aria-hidden="true"></span>
            <span>A11Y</span>
          </button>
          <button type="button" class="util-btn" data-action="mute" aria-pressed="false">
            <span class="util-led" aria-hidden="true"></span>
            <span data-role="mute-label">SFX</span>
          </button>
          <button type="button" class="util-btn" data-action="feature" aria-label="Feature Ideas">+ IDEA</button>
        </div>
      </header>

      <div id="bop-a11y-drawer" class="a11y-drawer" hidden>
        <div class="a11y-drawer-head">
          <span>ACCESSIBILITY SUITE</span>
          <span>SAVED LOCALLY</span>
        </div>
        <div class="a11y-grid">
          ${a11ySwitches}
        </div>
      </div>

      <div class="lcd-bezel">
        <div class="lcd-screen" data-role="lcd-screen" data-phase="idle">
          <div class="lcd-meta-row">
            <span class="lcd-phase-tag">
              <span class="lcd-phase-dot" aria-hidden="true"></span>
              <span data-role="lcd-phase">READY</span>
            </span>
            <span data-role="lcd-attempt">ATTEMPT 1/${APP_CONFIG.maxAttempts}</span>
          </div>
          <div class="lcd-callout" data-role="lcd-callout" aria-live="polite">PRESS START · 10 MOVES</div>
          <div class="lcd-notice" data-role="lcd-notice">TAP, DRAG OR KEYS · [R] START</div>
        </div>
      </div>

      <div class="led-panel" aria-label="10-step combo progress">
        <div class="led-strip" data-role="led-strip">
          ${leds}
        </div>
        <div class="led-footer">
          <div class="attempt-pips-wrap">
            <span class="led-caption">TRIES</span>
            <div class="attempt-pips" data-role="attempt-pips">
              ${pips}
            </div>
          </div>
          <span class="led-caption" data-role="step-counter">00/${APP_CONFIG.sequenceLength}</span>
        </div>
      </div>

      <div class="hard-bar">
        <button
          type="button"
          class="hard-switch"
          role="switch"
          aria-checked="false"
          data-action="hard-mode"
        >
          <span class="hard-dot" aria-hidden="true"></span>
          <span>HARD 2.0s</span>
          <span class="hard-lock" data-role="hard-lock" hidden aria-label="Locked">
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <rect x="2.25" y="5.5" width="7.5" height="5.25" rx="1.2" stroke="currentColor" stroke-width="1.4" />
              <path d="M4 5.5V3.9a2 2 0 1 1 4 0v1.6" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
            </svg>
          </span>
        </button>
        <div
          class="timer-track"
          data-role="timer-track"
          data-active="false"
          data-urgent="false"
          role="progressbar"
          aria-label="Hard Mode move timer"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow="0"
        >
          <div class="timer-fill" data-role="timer-fill"></div>
        </div>
      </div>

      <div class="controls-faceplate" role="group" aria-label="Hardware controls">
        <div class="control-col">
          <button
            type="button"
            class="hw-control hw-control--tall"
            data-move="twist"
            aria-label="Twist knob (keys A, D, Left or Right)"
          >
            <div class="twist-well" aria-hidden="true">
              <div class="twist-knob">
                <div class="twist-cap">
                  <span class="twist-notch"></span>
                </div>
              </div>
            </div>
            <div class="ctrl-meta">
              <span class="ctrl-title">TWIST ↻</span>
              <span class="ctrl-key">A / D</span>
            </div>
          </button>
        </div>

        <div class="control-col">
          <button
            type="button"
            class="hw-control hw-control--flick"
            data-move="flick"
            aria-label="Flick switch (keys W or Up)"
          >
            <div class="flick-slot" aria-hidden="true">
              <span class="flick-nub"></span>
            </div>
            <div class="ctrl-meta">
              <span class="ctrl-title">FLICK ↔</span>
              <span class="ctrl-key">W / ↑</span>
            </div>
          </button>

          <button
            type="button"
            class="hw-control hw-control--bop"
            data-move="bop"
            aria-label="Bop button (Space or Enter)"
          >
            <div class="bop-collar" aria-hidden="true">
              <span class="bop-dome"></span>
            </div>
            <div class="ctrl-meta">
              <span class="ctrl-title">BOP ●</span>
              <span class="ctrl-key">SPACE</span>
            </div>
          </button>
        </div>

        <div class="control-col">
          <button
            type="button"
            class="hw-control hw-control--tall"
            data-move="pull"
            aria-label="Pull fader (keys S or Down)"
          >
            <div class="pull-channel" aria-hidden="true">
              <span class="pull-rail"></span>
              <span class="pull-cap"></span>
            </div>
            <div class="ctrl-meta">
              <span class="ctrl-title">PULL ↓</span>
              <span class="ctrl-key">S / ↓</span>
            </div>
          </button>
        </div>
      </div>

      <button type="button" class="primary-action-btn" data-action="primary" data-tone="idle">
        <span class="primary-action-left">
          <span class="primary-status-led" aria-hidden="true"></span>
          <span data-role="primary-label">START DAILY</span>
        </span>
        <span class="primary-keycap">R</span>
      </button>

      <div class="sr-only" data-role="sr-live" aria-live="assertive" aria-atomic="true"></div>
    </section>
  `;
}

/**
 * Mounts the Style B Pocket Synth Hardware deck into `container`.
 */
export function mountDeck(
  container: HTMLElement,
  callbacks: DeckCallbacks
): DeckView {
  container.innerHTML = buildDeckMarkup();

  const root = container.querySelector<HTMLElement>('.hardware-deck')!;
  const brandMetaEl = root.querySelector<HTMLElement>('[data-role="brand-meta"]')!;
  const dailyBtn = root.querySelector<HTMLButtonElement>('[data-mode="daily"]')!;
  const practiceBtn = root.querySelector<HTMLButtonElement>('[data-mode="practice"]')!;
  const helpBtn = root.querySelector<HTMLButtonElement>('[data-action="help"]')!;
  const statsBtn = root.querySelector<HTMLButtonElement>('[data-action="stats"]')!;
  const a11yBtn = root.querySelector<HTMLButtonElement>('[data-action="a11y"]')!;
  const muteBtn = root.querySelector<HTMLButtonElement>('[data-action="mute"]')!;
  const muteLabelEl = root.querySelector<HTMLElement>('[data-role="mute-label"]')!;
  const featureBtn = root.querySelector<HTMLButtonElement>('[data-action="feature"]')!;
  const a11yDrawer = root.querySelector<HTMLElement>('#bop-a11y-drawer')!;
  const a11yToggleEls = Array.from(
    root.querySelectorAll<HTMLButtonElement>('[data-a11y-key]')
  );

  const lcdScreenEl = root.querySelector<HTMLElement>('[data-role="lcd-screen"]')!;
  const lcdPhaseEl = root.querySelector<HTMLElement>('[data-role="lcd-phase"]')!;
  const lcdAttemptEl = root.querySelector<HTMLElement>('[data-role="lcd-attempt"]')!;
  const lcdCalloutEl = root.querySelector<HTMLElement>('[data-role="lcd-callout"]')!;
  const lcdNoticeEl = root.querySelector<HTMLElement>('[data-role="lcd-notice"]')!;
  const srLiveEl = root.querySelector<HTMLElement>('[data-role="sr-live"]')!;

  const ledEls = Array.from(root.querySelectorAll<HTMLElement>('[data-led]'));
  const pipEls = Array.from(root.querySelectorAll<HTMLElement>('[data-pip]'));
  const stepCounterEl = root.querySelector<HTMLElement>('[data-role="step-counter"]')!;

  const hardSwitchBtn = root.querySelector<HTMLButtonElement>('[data-action="hard-mode"]')!;
  const hardLockEl = root.querySelector<HTMLElement>('[data-role="hard-lock"]')!;
  const timerTrackEl = root.querySelector<HTMLElement>('[data-role="timer-track"]')!;
  const timerFillEl = root.querySelector<HTMLElement>('[data-role="timer-fill"]')!;

  const primaryBtn = root.querySelector<HTMLButtonElement>('[data-action="primary"]')!;
  const primaryLabelEl = root.querySelector<HTMLElement>('[data-role="primary-label"]')!;

  const moveButtonMap: Record<Move, HTMLButtonElement> = {
    bop: root.querySelector<HTMLButtonElement>('[data-move="bop"]')!,
    twist: root.querySelector<HTMLButtonElement>('[data-move="twist"]')!,
    pull: root.querySelector<HTMLButtonElement>('[data-move="pull"]')!,
    flick: root.querySelector<HTMLButtonElement>('[data-move="flick"]')!,
  };

  let a11yOpen = false;
  let currentA11y: A11ySettings = {
    voiceCallouts: false,
    highContrast: false,
    slowPlayback: false,
    reducedMotion: false,
    haptics: true,
  };
  let currentHardMode = false;
  let noticeOverride: string | null = null;
  let lastDefaultNotice = 'TAP, DRAG OR KEYS · [R] START';
  let noticeTimer: number | null = null;
  let errorTimer: number | null = null;
  const flashTimers = new Map<Move, number>();

  dailyBtn.addEventListener('click', () => callbacks.onSwitchMode('daily'));
  practiceBtn.addEventListener('click', () => callbacks.onSwitchMode('practice'));
  helpBtn.addEventListener('click', () => callbacks.onOpenHelp());
  statsBtn.addEventListener('click', () => callbacks.onOpenStats());
  featureBtn.addEventListener('click', () => callbacks.onOpenFeature());
  muteBtn.addEventListener('click', () => callbacks.onToggleMute());
  primaryBtn.addEventListener('click', () => callbacks.onPrimaryAction());

  hardSwitchBtn.addEventListener('click', () => {
    callbacks.onToggleHardMode(!currentHardMode);
  });

  a11yBtn.addEventListener('click', () => {
    a11yOpen = !a11yOpen;
    a11yDrawer.hidden = !a11yOpen;
    a11yBtn.setAttribute('aria-expanded', String(a11yOpen));
    a11yBtn.classList.toggle('is-active', a11yOpen);
  });

  for (const toggleBtn of a11yToggleEls) {
    toggleBtn.addEventListener('click', () => {
      const key = toggleBtn.dataset.a11yKey as keyof A11ySettings;
      const next: A11ySettings = {
        ...currentA11y,
        [key]: !currentA11y[key],
      };
      currentA11y = next;
      callbacks.onUpdateA11y(next);
    });
  }

  function applyThemeFlags(a11y: A11ySettings): void {
    const hc = String(a11y.highContrast);
    const rm = String(a11y.reducedMotion);
    document.documentElement.setAttribute('data-high-contrast', hc);
    document.documentElement.setAttribute('data-reduced-motion', rm);
    root.setAttribute('data-high-contrast', hc);
    root.setAttribute('data-reduced-motion', rm);
  }

  function defaultNoticeText(snapshot: GameSnapshot, a11y: A11ySettings): string {
    const speedTag = a11y.slowPlayback ? ' · 0.7×' : '';
    const voiceTag = a11y.voiceCallouts ? ' · VOICE' : '';
    switch (snapshot.phase) {
      case 'idle':
        return `TAP, DRAG OR KEYS · [R] START${speedTag}${voiceTag}`;
      case 'watching':
        return `MEMORISE ALL 10 MOVES${speedTag}${voiceTag}`;
      case 'playing':
        return snapshot.hardMode
          ? 'HARD MODE: 2.0s PER MOVE!'
          : 'SPACE:BOP · A/D:TWIST · S:PULL · W:FLICK';
      case 'attempt_failed': {
        const left = APP_CONFIG.maxAttempts - snapshot.attempts.length;
        return `${left} ${left === 1 ? 'TRY' : 'TRIES'} LEFT · PRESS [R] TO REPLAY`;
      }
      case 'won':
        return snapshot.mode === 'daily'
          ? 'DAILY CLEARED · PRESS [R] FOR RESULTS'
          : 'COMBO CLEARED · PRESS [R] FOR NEW RUN';
      case 'lost':
        return snapshot.mode === 'daily'
          ? 'DAILY COMPLETE · TRY PRACTICE MODE'
          : 'PRESS [R] FOR A FRESH PRACTICE COMBO';
    }
  }

  function render(snapshot: GameSnapshot, uiState: DeckUiState): void {
    currentA11y = { ...uiState.a11y };
    currentHardMode = snapshot.hardMode;

    if (uiState.a11yOpen !== undefined) {
      a11yOpen = uiState.a11yOpen;
    }

    applyThemeFlags(uiState.a11y);

    // Header brand & mode
    brandMetaEl.textContent =
      snapshot.mode === 'daily'
        ? `#${snapshot.puzzleNumber} · ${snapshot.dateStr}`
        : 'PRACTICE · UNLIMITED';
    dailyBtn.setAttribute('aria-pressed', String(snapshot.mode === 'daily'));
    practiceBtn.setAttribute('aria-pressed', String(snapshot.mode === 'practice'));

    // Utility controls
    a11yDrawer.hidden = !a11yOpen;
    a11yBtn.setAttribute('aria-expanded', String(a11yOpen));
    a11yBtn.classList.toggle('is-active', a11yOpen);
    a11yBtn.classList.toggle('is-lit-teal', hasAnyCustomA11yActive(uiState.a11y));

    muteBtn.setAttribute('aria-pressed', String(uiState.muted));
    muteBtn.classList.toggle('is-lit-orange', uiState.muted);
    muteBtn.classList.toggle('is-lit-teal', !uiState.muted);
    muteLabelEl.textContent = uiState.muted ? 'MUTE' : 'SFX';

    for (const toggleBtn of a11yToggleEls) {
      const key = toggleBtn.dataset.a11yKey as keyof A11ySettings;
      toggleBtn.setAttribute('aria-checked', String(uiState.a11y[key]));
    }

    // LCD status
    lcdScreenEl.dataset.phase = snapshot.phase;
    const shownAttempt =
      snapshot.phase === 'won' || snapshot.phase === 'lost'
        ? snapshot.attempts.length
        : Math.min(APP_CONFIG.maxAttempts, snapshot.attempts.length + 1);
    lcdAttemptEl.textContent = `ATTEMPT ${shownAttempt}/${APP_CONFIG.maxAttempts}`;

    const lastAttempt = snapshot.attempts[snapshot.attempts.length - 1];
    delete lcdCalloutEl.dataset.moveTone;

    if (snapshot.phase === 'watching') {
      lcdPhaseEl.textContent = uiState.a11y.slowPlayback ? 'WATCH · 0.7×' : 'WATCH COMBO';
      if (
        uiState.activePlaybackStep !== null &&
        uiState.activePlaybackStep !== undefined &&
        uiState.activePlaybackMove
      ) {
        lcdCalloutEl.textContent = formatMoveCallout(
          uiState.activePlaybackStep + 1,
          uiState.activePlaybackMove
        );
        lcdCalloutEl.dataset.moveTone = uiState.activePlaybackMove;
      } else {
        lcdCalloutEl.textContent = 'GET READY...';
      }
    } else if (snapshot.phase === 'playing') {
      lcdPhaseEl.textContent = snapshot.hardMode ? 'YOUR TURN · HARD' : 'YOUR TURN';
      if (snapshot.stepIndex === 0) {
        lcdCalloutEl.textContent = `STEP 01/${snapshot.sequence.length} · GO!`;
      } else {
        const lastMove = snapshot.sequence[snapshot.stepIndex - 1];
        lcdCalloutEl.textContent = formatMoveCallout(snapshot.stepIndex, lastMove);
        lcdCalloutEl.dataset.moveTone = lastMove;
      }
    } else if (snapshot.phase === 'attempt_failed') {
      lcdPhaseEl.textContent = lastAttempt?.timedOut ? 'TIME UP' : 'MISSED';
      const failedAt = (snapshot.lastWrongStep ?? lastAttempt?.reached ?? 0) + 1;
      const padded = String(failedAt).padStart(2, '0');
      lcdCalloutEl.textContent = lastAttempt?.timedOut
        ? `TIME UP AT ${padded} · RETRY`
        : `MISSED AT ${padded} · RETRY`;
      lcdCalloutEl.dataset.moveTone = 'bop';
    } else if (snapshot.phase === 'won') {
      lcdPhaseEl.textContent = snapshot.hardMode ? 'CLEARED · HARD' : 'CLEARED';
      const timeStr =
        snapshot.winTimeMs !== null ? ` · ${formatSeconds(snapshot.winTimeMs)}` : '';
      lcdCalloutEl.textContent = `WON ${snapshot.attempts.length}/${APP_CONFIG.maxAttempts}${timeStr}`;
      lcdCalloutEl.dataset.moveTone = 'flick';
    } else if (snapshot.phase === 'lost') {
      lcdPhaseEl.textContent = 'OUT OF TRIES';
      lcdCalloutEl.textContent = `FAILED X/${APP_CONFIG.maxAttempts}`;
      lcdCalloutEl.dataset.moveTone = 'bop';
    } else {
      lcdPhaseEl.textContent = 'READY';
      lcdCalloutEl.textContent =
        snapshot.mode === 'daily'
          ? `DAILY #${snapshot.puzzleNumber} · 10 MOVES`
          : 'PRACTICE · 10 MOVES';
    }

    lastDefaultNotice = defaultNoticeText(snapshot, uiState.a11y);
    lcdNoticeEl.textContent = noticeOverride ?? lastDefaultNotice;

    // 10-LED Progress Strip (colorblind-safe symbols)
    const activeStep =
      snapshot.phase === 'watching' ? (uiState.activePlaybackStep ?? null) : null;

    for (let i = 0; i < ledEls.length; i += 1) {
      const led = ledEls[i];
      let state: 'idle' | 'active' | 'cleared' | 'error' = 'idle';
      let symbol = '·';

      if (snapshot.phase === 'watching') {
        if (activeStep !== null && i === activeStep) {
          state = 'active';
          symbol = '●';
        }
      } else if (snapshot.phase === 'playing') {
        if (i < snapshot.stepIndex) {
          state = 'cleared';
          symbol = '✓';
        }
      } else if (snapshot.phase === 'won') {
        state = 'cleared';
        symbol = '✓';
      } else if (
        snapshot.phase === 'attempt_failed' ||
        snapshot.phase === 'lost'
      ) {
        const failedStep = snapshot.lastWrongStep ?? lastAttempt?.reached ?? null;
        if (failedStep !== null) {
          if (i < failedStep) {
            state = 'cleared';
            symbol = '✓';
          } else if (i === failedStep) {
            state = 'error';
            symbol = '×';
          }
        }
      }

      led.dataset.state = state;
      led.textContent = symbol;
    }

    const displayProgress =
      snapshot.phase === 'won'
        ? snapshot.sequence.length
        : snapshot.phase === 'watching' && activeStep !== null
          ? activeStep + 1
          : snapshot.stepIndex;
    stepCounterEl.textContent = `${String(displayProgress).padStart(2, '0')}/${snapshot.sequence.length}`;

    // Attempt pips
    for (let i = 0; i < pipEls.length; i += 1) {
      const pip = pipEls[i];
      const attempt = snapshot.attempts[i];
      if (attempt) {
        pip.dataset.result = attempt.won ? 'won' : 'failed';
      } else if (
        i === snapshot.attempts.length &&
        (snapshot.phase === 'watching' || snapshot.phase === 'playing')
      ) {
        pip.dataset.result = 'current';
      } else {
        pip.dataset.result = 'empty';
      }
    }

    // Hard Mode toggle
    hardSwitchBtn.setAttribute('aria-checked', String(snapshot.hardMode));
    const hardDisabled =
      snapshot.phase === 'watching' ||
      snapshot.phase === 'playing' ||
      snapshot.hardModeLocked;
    hardSwitchBtn.disabled = hardDisabled;
    hardLockEl.hidden = !snapshot.hardModeLocked;

    if (!snapshot.hardMode || snapshot.phase !== 'playing') {
      timerTrackEl.dataset.active = 'false';
      timerTrackEl.dataset.urgent = 'false';
      timerFillEl.style.transform = 'scaleX(0)';
      timerTrackEl.setAttribute('aria-valuenow', '0');
    }

    // Primary Action Button
    primaryBtn.dataset.tone = snapshot.phase;
    if (snapshot.phase === 'idle') {
      primaryBtn.disabled = false;
      primaryLabelEl.textContent =
        snapshot.mode === 'daily' ? 'START DAILY' : 'START PRACTICE';
    } else if (snapshot.phase === 'watching') {
      primaryBtn.disabled = true;
      primaryLabelEl.textContent = 'WATCH COMBO...';
    } else if (snapshot.phase === 'playing') {
      primaryBtn.disabled = true;
      primaryLabelEl.textContent = 'YOUR TURN · TAP CONTROLS';
    } else if (snapshot.phase === 'attempt_failed') {
      primaryBtn.disabled = false;
      primaryLabelEl.textContent = 'REPLAY & TRY AGAIN';
    } else {
      primaryBtn.disabled = false;
      primaryLabelEl.textContent =
        snapshot.mode === 'daily' ? 'VIEW RESULTS' : 'NEW PRACTICE';
    }
  }

  function flashMove(move: Move, durationMs: number, stepLabel?: string): void {
    const btn = moveButtonMap[move];
    if (!btn) {
      return;
    }

    const existing = flashTimers.get(move);
    if (existing !== undefined) {
      window.clearTimeout(existing);
    }

    btn.classList.add('is-flashing');
    if (stepLabel) {
      lcdCalloutEl.textContent = stepLabel;
      lcdCalloutEl.dataset.moveTone = move;
    }

    const timerId = window.setTimeout(() => {
      btn.classList.remove('is-flashing');
      flashTimers.delete(move);
    }, Math.max(60, durationMs));
    flashTimers.set(move, timerId);
  }

  function flashError(): void {
    if (errorTimer !== null) {
      window.clearTimeout(errorTimer);
    }
    root.classList.remove('is-error');
    // Force reflow so rapid consecutive errors retrigger animation cleanly
    void root.offsetWidth;
    root.classList.add('is-error');
    errorTimer = window.setTimeout(() => {
      root.classList.remove('is-error');
      errorTimer = null;
    }, 360);
  }

  function setTimerProgress(ratio: number | null, urgent = false): void {
    if (ratio === null) {
      timerTrackEl.dataset.active = 'false';
      timerTrackEl.dataset.urgent = 'false';
      timerFillEl.style.transform = 'scaleX(0)';
      timerTrackEl.setAttribute('aria-valuenow', '0');
      return;
    }

    const clamped = Math.max(0, Math.min(1, ratio));
    timerTrackEl.dataset.active = 'true';
    timerTrackEl.dataset.urgent = String(urgent);
    timerFillEl.style.transform = `scaleX(${clamped.toFixed(4)})`;
    timerTrackEl.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
  }

  function setLcdNotice(text: string): void {
    if (noticeTimer !== null) {
      window.clearTimeout(noticeTimer);
    }
    noticeOverride = text;
    lcdNoticeEl.textContent = text;
    noticeTimer = window.setTimeout(() => {
      noticeOverride = null;
      noticeTimer = null;
      lcdNoticeEl.textContent = lastDefaultNotice;
    }, 3600);
  }

  function clearLcdNotice(): void {
    if (noticeTimer !== null) {
      window.clearTimeout(noticeTimer);
      noticeTimer = null;
    }
    noticeOverride = null;
    lcdNoticeEl.textContent = lastDefaultNotice;
  }

  function announceSr(text: string): void {
    srLiveEl.textContent = '';
    window.setTimeout(() => {
      srLiveEl.textContent = text;
    }, 10);
  }

  return {
    root,
    render,
    flashMove,
    flashError,
    setTimerProgress,
    setLcdNotice,
    clearLcdNotice,
    announceSr,
  };
}
