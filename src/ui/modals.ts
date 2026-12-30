import { APP_CONFIG } from '../config.ts';
import type { GameSnapshot } from '../engine/game.ts';
import { formatShareCard } from '../engine/share.ts';
import type { FeatureIdea, LifetimeStats } from '../engine/types.ts';
import type { BopStore } from '../storage/store.ts';

export type FeatureCategory = FeatureIdea['category'];

export interface FeatureDraft {
  category: FeatureCategory;
  title: string;
  details: string;
}

export interface FeatureSubmissionLinks {
  formattedText: string;
  githubUrl: string | null;
  mailtoUrl: string | null;
  formUrl: string | null;
}

export interface ModalManagerDeps {
  store: Pick<BopStore, 'loadIdeas' | 'addIdea'>;
  feedbackConfig?: {
    githubRepo: string;
    email: string;
    formUrl: string;
  };
  deployUrl?: string;
  copyText?: (text: string) => Promise<boolean>;
  nativeShare?: ((data: { title: string; text: string }) => Promise<void>) | null;
  now?: () => Date;
  onNotice?: (text: string) => void;
  onShareCopy?: () => void;
  onPlayPractice?: () => void;
}

export interface ModalManager {
  openHelp(): void;
  openStats(snapshot: GameSnapshot, stats: LifetimeStats): void;
  openFeature(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

const FEATURE_CATEGORIES: readonly FeatureCategory[] = [
  'New Move',
  'Game Mode',
  'Sound / Look',
  'Other',
];

const DISTRIBUTION_KEYS = ['1', '2', '3', '4', '5', 'X'] as const;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function pad2(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, '0');
}

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

/**
 * Formats a feature idea into copyable text and builds conditional external submission links.
 */
export function buildFeatureLinks(
  idea: FeatureDraft,
  config?: { githubRepo: string; email: string; formUrl: string },
): FeatureSubmissionLinks {
  const title = idea.title.trim();
  const details = idea.details.trim();
  const formattedText = [
    `[${APP_CONFIG.appName} Feature Idea — ${idea.category}]`,
    `Title: ${title}`,
    `Details: ${details || '(none)'}`,
  ].join('\n');

  const rawRepo = config?.githubRepo?.trim().replace(/^\/+|\/+$/g, '') ?? '';
  const githubUrl = rawRepo
    ? `https://github.com/${rawRepo}/issues/new?title=${encodeURIComponent(
        `[${idea.category}] ${title}`,
      )}&body=${encodeURIComponent(formattedText)}&labels=feature-request`
    : null;

  const email = config?.email?.trim() ?? '';
  const mailtoUrl = email
    ? `mailto:${email}?subject=${encodeURIComponent(
        `${APP_CONFIG.appName} Feature Idea: ${title}`,
      )}&body=${encodeURIComponent(formattedText)}`
    : null;

  const rawFormUrl = config?.formUrl?.trim() ?? '';
  const formUrl = rawFormUrl || null;

  return {
    formattedText,
    githubUrl,
    mailtoUrl,
    formUrl,
  };
}

/**
 * Computes remaining time until next local midnight (24:00:00 local time) as zero-padded HH:MM:SS.
 */
export function formatCountdownToMidnight(now: Date = new Date()): string {
  const nextMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    0,
    0,
    0,
    0,
  );
  const diffMs = Math.max(0, nextMidnight.getTime() - now.getTime());
  const totalSeconds = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
}

async function defaultCopyText(text: string): Promise<boolean> {
  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function'
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below.
  }

  let textarea: HTMLTextAreaElement | null = null;
  try {
    textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    if (textarea && textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
  }
}

function resolveShareUrl(deployUrl?: string): string | undefined {
  const configured = (deployUrl ?? APP_CONFIG.deployUrl).trim();
  if (configured) {
    return configured;
  }
  try {
    const origin = window.location?.origin;
    if (origin && origin !== 'null' && !origin.startsWith('file:')) {
      return origin;
    }
  } catch {
    // Ignore restricted location environments.
  }
  return undefined;
}

function resolveNativeShare(
  injected: ModalManagerDeps['nativeShare'],
): ((data: { title: string; text: string }) => Promise<void>) | null {
  if (injected !== undefined) {
    return injected;
  }
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    return (data) => navigator.share(data);
  }
  return null;
}

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) {
    el.className = className;
  }
  if (text !== undefined) {
    el.textContent = text;
  }
  return el;
}

/**
 * Creates a hardware-styled modal manager for How to Play, Results/Stats, and Suggest a Feature.
 */
export function createModalManager(
  host: HTMLElement,
  deps: ModalManagerDeps,
): ModalManager {
  const copyFn = deps.copyText ?? defaultCopyText;
  const shareFn = resolveNativeShare(deps.nativeShare);
  const nowFn = deps.now ?? (() => new Date());
  const feedbackConfig = deps.feedbackConfig ?? APP_CONFIG.feedback;

  const backdrop = createElement('div', 'bop-modal-backdrop');
  backdrop.hidden = true;
  host.appendChild(backdrop);

  let open = false;
  let destroyed = false;
  let previousFocus: HTMLElement | null = null;
  let countdownIntervalId: number | null = null;
  const activeTimers = new Set<number>();

  function clearTransientTimers(): void {
    if (countdownIntervalId !== null) {
      window.clearInterval(countdownIntervalId);
      countdownIntervalId = null;
    }
    for (const id of activeTimers) {
      window.clearTimeout(id);
    }
    activeTimers.clear();
  }

  function scheduleTimer(callback: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      activeTimers.delete(id);
      callback();
    }, ms);
    activeTimers.add(id);
  }

  function restoreFocus(): void {
    const target = previousFocus;
    previousFocus = null;
    if (target && target.isConnected) {
      try {
        target.focus();
      } catch {
        // Ignore focus errors on non-focusable elements.
      }
    }
  }

  function close(): void {
    if (!open) {
      return;
    }
    clearTransientTimers();
    open = false;
    backdrop.hidden = true;
    backdrop.replaceChildren();
    restoreFocus();
  }

  function mountDialog(titleText: string, subtitleText?: string): {
    dialog: HTMLElement;
    body: HTMLElement;
  } {
    if (!open) {
      previousFocus =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    }
    clearTransientTimers();

    const dialog = createElement('div', 'bop-modal');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'bop-modal-title');
    dialog.tabIndex = -1;

    const header = createElement('header', 'bop-modal-header');
    const titleGroup = createElement('div', 'bop-modal-title-group');
    const title = createElement('h2', 'bop-modal-title', titleText);
    title.id = 'bop-modal-title';
    titleGroup.appendChild(title);

    if (subtitleText) {
      titleGroup.appendChild(
        createElement('span', 'bop-modal-subtitle', subtitleText),
      );
    }

    const closeBtn = createElement('button', 'bop-modal-close', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close dialog');
    closeBtn.addEventListener('click', close);

    header.appendChild(titleGroup);
    header.appendChild(closeBtn);

    const body = createElement('div', 'bop-modal-body');

    dialog.appendChild(header);
    dialog.appendChild(body);

    backdrop.replaceChildren(dialog);
    backdrop.hidden = false;
    open = true;

    return { dialog, body };
  }

  function focusDialogInitial(dialog: HTMLElement): void {
    const autoTarget = dialog.querySelector<HTMLElement>('[data-autofocus]');
    if (autoTarget) {
      autoTarget.focus();
      return;
    }
    const closeBtn = dialog.querySelector<HTMLElement>('.bop-modal-close');
    if (closeBtn) {
      closeBtn.focus();
      return;
    }
    dialog.focus();
  }

  function onBackdropClick(event: MouseEvent): void {
    if (event.target === backdrop) {
      close();
    }
  }

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (!open) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Tab') {
      const dialog = backdrop.querySelector<HTMLElement>('[role="dialog"]');
      if (!dialog) {
        return;
      }
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => !el.hidden && !el.closest('[hidden]'));
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === first || !dialog.contains(document.activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  backdrop.addEventListener('click', onBackdropClick);
  window.addEventListener('keydown', onDocumentKeyDown);

  function openHelp(): void {
    if (destroyed) {
      return;
    }
    const { dialog, body } = mountDialog(
      'HOW TO PLAY',
      `${APP_CONFIG.appName} POCKET SYNTH MANUAL`,
    );

    // Controls section
    const controlsSection = createElement('section', 'modal-section');
    controlsSection.appendChild(
      createElement('h3', 'modal-section-title', 'THE 4 HARDWARE CONTROLS'),
    );

    const controlsGrid = createElement('div', 'help-controls-grid');
    const controlSpecs: ReadonlyArray<{
      tone: string;
      badge: string;
      keys: string;
      desc: string;
    }> = [
      {
        tone: 'bop',
        badge: 'BOP ●',
        keys: 'SPACE / ENTER',
        desc: 'Tap the orange pad or press Space.',
      },
      {
        tone: 'twist',
        badge: 'TWIST ↻',
        keys: 'A / D / ← / →',
        desc: 'Tap, drag the knob, or press A/D.',
      },
      {
        tone: 'pull',
        badge: 'PULL ↓',
        keys: 'S / ↓',
        desc: 'Tap, pull fader down, or press S.',
      },
      {
        tone: 'flick',
        badge: 'FLICK ↔',
        keys: 'W / ↑',
        desc: 'Tap, swipe sideways, or press W.',
      },
    ];

    for (const spec of controlSpecs) {
      const card = createElement('div', 'help-control-card');
      const top = createElement('div', 'help-control-top');
      const chip = createElement('span', `help-chip help-chip--${spec.tone}`, spec.badge);
      const keycap = createElement('span', 'help-keycap', spec.keys);
      top.appendChild(chip);
      top.appendChild(keycap);
      card.appendChild(top);
      card.appendChild(createElement('p', 'help-control-desc', spec.desc));
      controlsGrid.appendChild(card);
    }
    controlsSection.appendChild(controlsGrid);
    body.appendChild(controlsSection);

    // Gameplay loop section
    const loopSection = createElement('section', 'modal-section');
    loopSection.appendChild(
      createElement(
        'h3',
        'modal-section-title',
        `${APP_CONFIG.maxAttempts}-ATTEMPT FULL COMBO MASTERY`,
      ),
    );
    const loopList = createElement('ul', 'help-list');
    const loopItems = [
      `Watch and listen as the synth plays all ${APP_CONFIG.sequenceLength} moves in today's Daily combo.`,
      'Repeat the full sequence from memory using taps, physical drags, or keyboard shortcuts (press R to Start/Replay).',
      'A wrong move shows how far you got (✓ cleared, × miss) and lets you replay the combo — up to 5 attempts.',
    ];
    for (const text of loopItems) {
      loopList.appendChild(createElement('li', undefined, text));
    }
    loopSection.appendChild(loopList);
    body.appendChild(loopSection);

    // Hard mode & A11Y section
    const modesSection = createElement('section', 'modal-section');
    modesSection.appendChild(
      createElement('h3', 'modal-section-title', 'HARD MODE & ACCESSIBILITY'),
    );
    const modesList = createElement('ul', 'help-list');
    modesList.appendChild(
      createElement(
        'li',
        undefined,
        'HARD 2.0s: Adds a 2.0s timer per move. Locks once Daily Attempt 1 starts and awards the 🔥 HARD badge on your share card.',
      ),
    );
    modesList.appendChild(
      createElement(
        'li',
        undefined,
        'A11Y BAY: Toggle Voice Callouts, High Contrast, 0.7× Slow Speed, Haptics, and Reduced Motion from the A11Y button.',
      ),
    );
    modesSection.appendChild(modesList);
    body.appendChild(modesSection);

    const footer = createElement('div', 'modal-actions');
    const doneBtn = createElement('button', 'modal-btn modal-btn--primary', 'GOT IT');
    doneBtn.type = 'button';
    doneBtn.setAttribute('data-autofocus', 'true');
    doneBtn.addEventListener('click', close);
    footer.appendChild(doneBtn);
    body.appendChild(footer);

    focusDialogInitial(dialog);
  }

  function openStats(snapshot: GameSnapshot, stats: LifetimeStats): void {
    if (destroyed) {
      return;
    }

    const isCompleted = snapshot.phase === 'won' || snapshot.phase === 'lost';
    const { dialog, body } = mountDialog(
      isCompleted ? `DAILY #${snapshot.puzzleNumber} RESULTS` : 'STATISTICS',
      `#${snapshot.puzzleNumber} · ${snapshot.dateStr}`,
    );

    // Daily summary banner
    const banner = createElement('div', 'stats-banner');
    let bannerTone: 'won' | 'lost' | 'progress' = 'progress';
    let bannerText: string;

    if (snapshot.phase === 'won') {
      bannerTone = 'won';
      const hardTag = snapshot.hardMode ? ' · 🔥 HARD' : '';
      const timeTag =
        snapshot.winTimeMs !== null
          ? ` · ${(snapshot.winTimeMs / 1000).toFixed(1)}s`
          : '';
      bannerText = `WON ${snapshot.attempts.length}/${APP_CONFIG.maxAttempts}${hardTag}${timeTag}`;
    } else if (snapshot.phase === 'lost') {
      bannerTone = 'lost';
      const hardTag = snapshot.hardMode ? ' · 🔥 HARD' : '';
      bannerText = `OUT OF TRIES · X/${APP_CONFIG.maxAttempts}${hardTag}`;
    } else if (snapshot.attempts.length > 0) {
      bannerText = `IN PROGRESS · ${snapshot.attempts.length}/${APP_CONFIG.maxAttempts} TRIES USED`;
    } else {
      bannerText = `DAILY #${snapshot.puzzleNumber} READY · 10 MOVES`;
    }
    banner.dataset.tone = bannerTone;
    banner.textContent = bannerText;
    body.appendChild(banner);

    // 4 Stat tiles
    const winPct =
      stats.played > 0 ? Math.round((stats.won / stats.played) * 100) : 0;
    const tilesGrid = createElement('div', 'stats-tiles');
    const tiles: ReadonlyArray<{ label: string; value: string }> = [
      { label: 'PLAYED', value: String(stats.played) },
      { label: 'WIN %', value: `${winPct}%` },
      { label: 'STREAK', value: String(stats.currentStreak) },
      { label: 'BEST', value: String(stats.maxStreak) },
    ];
    for (const tile of tiles) {
      const card = createElement('div', 'stat-tile');
      card.appendChild(createElement('span', 'stat-tile-value', tile.value));
      card.appendChild(createElement('span', 'stat-tile-label', tile.label));
      tilesGrid.appendChild(card);
    }
    body.appendChild(tilesGrid);

    // Attempt distribution bar chart
    const distSection = createElement('section', 'modal-section');
    distSection.appendChild(
      createElement('h3', 'modal-section-title', 'ATTEMPT DISTRIBUTION'),
    );
    const distChart = createElement('div', 'dist-chart');
    const maxCount = Math.max(
      1,
      ...DISTRIBUTION_KEYS.map((k) => stats.distribution[k]),
    );
    const highlightKey =
      snapshot.phase === 'won'
        ? String(snapshot.attempts.length)
        : snapshot.phase === 'lost'
          ? 'X'
          : null;

    for (const key of DISTRIBUTION_KEYS) {
      const count = stats.distribution[key];
      const isHighlight = highlightKey === key;
      const row = createElement('div', 'dist-row');
      if (isHighlight) {
        row.dataset.highlight = 'true';
      }

      row.appendChild(createElement('span', 'dist-label', key));

      const track = createElement('div', 'dist-track');
      const bar = createElement('div', 'dist-bar');
      const pct = count > 0 ? Math.max(10, Math.round((count / maxCount) * 100)) : 0;
      bar.style.width = `${pct}%`;
      if (isHighlight) {
        bar.classList.add(key === 'X' ? 'is-loss-highlight' : 'is-win-highlight');
      }
      track.appendChild(bar);
      row.appendChild(track);

      row.appendChild(createElement('span', 'dist-count', String(count)));
      distChart.appendChild(row);
    }
    distSection.appendChild(distChart);
    body.appendChild(distSection);

    // Completed Daily Share Card & Countdown
    if (isCompleted) {
      const shareText = formatShareCard({
        puzzleNumber: snapshot.puzzleNumber,
        attempts: snapshot.attempts,
        sequenceLength: snapshot.sequence.length || APP_CONFIG.sequenceLength,
        won: snapshot.phase === 'won',
        hardMode: snapshot.hardMode,
        winTimeMs: snapshot.winTimeMs,
        url: resolveShareUrl(deps.deployUrl),
      });

      const shareSection = createElement('section', 'modal-section');
      shareSection.appendChild(
        createElement('h3', 'modal-section-title', 'SPOILER-FREE SHARE CARD'),
      );

      const preview = createElement('pre', 'share-card-preview', shareText);
      preview.dataset.role = 'share-card-preview';
      shareSection.appendChild(preview);

      const shareActions = createElement('div', 'modal-actions modal-actions--row');
      const copyBtn = createElement(
        'button',
        'modal-btn modal-btn--accent',
        'COPY RESULT',
      );
      copyBtn.type = 'button';
      copyBtn.dataset.action = 'copy-result';
      copyBtn.setAttribute('data-autofocus', 'true');
      copyBtn.addEventListener('click', () => {
        void copyFn(shareText).then((copied) => {
          if (!open || !copyBtn.isConnected) {
            return;
          }
          if (copied) {
            copyBtn.textContent = 'COPIED ✓';
            deps.onShareCopy?.();
            deps.onNotice?.('RESULT COPIED TO CLIPBOARD');
          } else {
            copyBtn.textContent = 'COPY FAILED';
            deps.onNotice?.('COPY FAILED · SELECT TEXT ABOVE');
          }
          scheduleTimer(() => {
            if (open && copyBtn.isConnected) {
              copyBtn.textContent = 'COPY RESULT';
            }
          }, 2000);
        });
      });
      shareActions.appendChild(copyBtn);

      if (shareFn) {
        const shareBtn = createElement(
          'button',
          'modal-btn modal-btn--secondary',
          'SHARE',
        );
        shareBtn.type = 'button';
        shareBtn.dataset.action = 'native-share';
        shareBtn.addEventListener('click', () => {
          void shareFn({
            title: `${APP_CONFIG.appName} #${snapshot.puzzleNumber}`,
            text: shareText,
          }).catch(() => {
            // User dismissed native share sheet or share unavailable.
          });
        });
        shareActions.appendChild(shareBtn);
      }

      shareSection.appendChild(shareActions);

      // Next daily countdown readout
      const countdownRow = createElement('div', 'countdown-bar');
      countdownRow.appendChild(
        createElement('span', 'countdown-label', 'NEXT DAILY PUZZLE'),
      );
      const countdownValue = createElement(
        'span',
        'countdown-value',
        formatCountdownToMidnight(nowFn()),
      );
      countdownValue.dataset.role = 'next-daily-countdown';
      countdownRow.appendChild(countdownValue);
      shareSection.appendChild(countdownRow);

      countdownIntervalId = window.setInterval(() => {
        if (!open || !countdownValue.isConnected) {
          return;
        }
        countdownValue.textContent = formatCountdownToMidnight(nowFn());
      }, 1000);

      body.appendChild(shareSection);
    }

    // Footer CTAs
    const footerActions = createElement('div', 'modal-actions modal-actions--footer');
    if (deps.onPlayPractice) {
      const practiceBtn = createElement(
        'button',
        'modal-btn modal-btn--primary',
        'PRACTICE MODE',
      );
      practiceBtn.type = 'button';
      practiceBtn.dataset.action = 'play-practice';
      practiceBtn.addEventListener('click', () => {
        close();
        deps.onPlayPractice?.();
      });
      footerActions.appendChild(practiceBtn);
    }

    const suggestBtn = createElement(
      'button',
      'modal-btn modal-btn--secondary',
      '+ SUGGEST A FEATURE',
    );
    suggestBtn.type = 'button';
    suggestBtn.dataset.action = 'open-feature-from-stats';
    suggestBtn.addEventListener('click', () => {
      openFeature();
    });
    footerActions.appendChild(suggestBtn);
    body.appendChild(footerActions);

    focusDialogInitial(dialog);
  }

  function openFeature(): void {
    if (destroyed) {
      return;
    }

    const { dialog, body } = mountDialog(
      'SUGGEST A FEATURE',
      '$0 LOCAL IDEA BOARD · COPY OR SUBMIT',
    );

    let selectedCategory: FeatureCategory = 'New Move';
    let lastSubmittedDraft: FeatureDraft | null = null;

    const form = createElement('form', 'feature-form');
    form.dataset.role = 'feature-form';
    form.noValidate = true;

    // Category pill selector
    const catField = createElement('div', 'form-field');
    catField.appendChild(createElement('span', 'form-label', 'CATEGORY'));
    const pillGroup = createElement('div', 'category-pills');
    pillGroup.setAttribute('role', 'radiogroup');
    pillGroup.setAttribute('aria-label', 'Feature category');

    const pillButtons: HTMLButtonElement[] = [];
    for (const category of FEATURE_CATEGORIES) {
      const pill = createElement('button', 'category-pill', category);
      pill.type = 'button';
      pill.dataset.category = category;
      pill.setAttribute('role', 'radio');
      pill.setAttribute('aria-checked', String(category === selectedCategory));
      pill.addEventListener('click', () => {
        selectedCategory = category;
        for (const btn of pillButtons) {
          btn.setAttribute(
            'aria-checked',
            String(btn.dataset.category === selectedCategory),
          );
        }
        lastSubmittedDraft = null;
        renderExternalLinks();
      });
      pillButtons.push(pill);
      pillGroup.appendChild(pill);
    }
    catField.appendChild(pillGroup);
    form.appendChild(catField);

    // Title input
    const titleField = createElement('div', 'form-field');
    const titleLabel = createElement('label', 'form-label', 'IDEA TITLE (REQUIRED)');
    titleLabel.htmlFor = 'bop-feature-title-input';
    const titleInput = createElement('input', 'form-input');
    titleInput.id = 'bop-feature-title-input';
    titleInput.type = 'text';
    titleInput.maxLength = 80;
    titleInput.required = true;
    titleInput.placeholder = 'e.g. Spin dial move or 2-player pass & play';
    titleInput.dataset.role = 'feature-title';
    titleInput.setAttribute('data-autofocus', 'true');
    titleField.appendChild(titleLabel);
    titleField.appendChild(titleInput);
    form.appendChild(titleField);

    // Details textarea
    const detailsField = createElement('div', 'form-field');
    const detailsLabel = createElement('label', 'form-label', 'DETAILS (OPTIONAL)');
    detailsLabel.htmlFor = 'bop-feature-details-input';
    const detailsInput = createElement('textarea', 'form-textarea');
    detailsInput.id = 'bop-feature-details-input';
    detailsInput.maxLength = 400;
    detailsInput.rows = 3;
    detailsInput.placeholder = 'How should it sound, feel, or score?';
    detailsInput.dataset.role = 'feature-details';
    detailsField.appendChild(detailsLabel);
    detailsField.appendChild(detailsInput);
    form.appendChild(detailsField);

    // Inline error
    const errorEl = createElement('p', 'form-error');
    errorEl.dataset.role = 'feature-error';
    errorEl.setAttribute('role', 'alert');
    errorEl.hidden = true;
    form.appendChild(errorEl);

    // Submit button
    const submitBtn = createElement(
      'button',
      'modal-btn modal-btn--accent',
      'SAVE & COPY IDEA',
    );
    submitBtn.type = 'submit';
    submitBtn.dataset.action = 'save-feature';
    form.appendChild(submitBtn);

    body.appendChild(form);

    // Conditional external submission links
    const externalLinksWrap = createElement('div', 'feature-external-links');
    externalLinksWrap.dataset.role = 'feature-external-links';
    body.appendChild(externalLinksWrap);

    function currentDraftForLinks(): FeatureDraft {
      if (lastSubmittedDraft && !titleInput.value.trim()) {
        return lastSubmittedDraft;
      }
      return {
        category: selectedCategory,
        title: titleInput.value,
        details: detailsInput.value,
      };
    }

    function renderExternalLinks(): void {
      const links = buildFeatureLinks(currentDraftForLinks(), feedbackConfig);
      externalLinksWrap.replaceChildren();

      const items: HTMLAnchorElement[] = [];

      if (links.githubUrl && isSafeHttpUrl(links.githubUrl)) {
        const a = createElement(
          'a',
          'modal-btn modal-btn--secondary feature-ext-link',
          'OPEN GITHUB ISSUE',
        );
        a.href = links.githubUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.dataset.action = 'feature-github';
        items.push(a);
      }

      if (links.mailtoUrl && links.mailtoUrl.startsWith('mailto:')) {
        const a = createElement(
          'a',
          'modal-btn modal-btn--secondary feature-ext-link',
          'SEND EMAIL',
        );
        a.href = links.mailtoUrl;
        a.dataset.action = 'feature-email';
        items.push(a);
      }

      if (links.formUrl && isSafeHttpUrl(links.formUrl)) {
        const a = createElement(
          'a',
          'modal-btn modal-btn--secondary feature-ext-link',
          'OPEN FEEDBACK FORM',
        );
        a.href = links.formUrl;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.dataset.action = 'feature-form';
        items.push(a);
      }

      externalLinksWrap.hidden = items.length === 0;
      for (const anchor of items) {
        externalLinksWrap.appendChild(anchor);
      }
    }

    titleInput.addEventListener('input', () => {
      if (!errorEl.hidden && titleInput.value.trim().length > 0) {
        errorEl.hidden = true;
        errorEl.textContent = '';
      }
      lastSubmittedDraft = null;
      renderExternalLinks();
    });

    detailsInput.addEventListener('input', () => {
      lastSubmittedDraft = null;
      renderExternalLinks();
    });

    // Saved ideas list section
    const savedSection = createElement('section', 'modal-section');
    savedSection.appendChild(
      createElement('h3', 'modal-section-title', 'YOUR SAVED IDEAS'),
    );
    const savedList = createElement('div', 'saved-ideas-list');
    savedList.dataset.role = 'saved-ideas-list';
    savedSection.appendChild(savedList);
    body.appendChild(savedSection);

    function renderSavedIdeas(ideas: FeatureIdea[]): void {
      savedList.replaceChildren();
      if (ideas.length === 0) {
        savedList.appendChild(
          createElement(
            'p',
            'saved-ideas-empty',
            'No saved ideas yet — add your first idea above.',
          ),
        );
        return;
      }

      for (const idea of ideas) {
        const card = createElement('article', 'saved-idea-card');

        const metaRow = createElement('div', 'saved-idea-meta');
        metaRow.appendChild(
          createElement('span', 'saved-idea-badge', idea.category),
        );
        const rightMeta = createElement('div', 'saved-idea-meta-right');
        rightMeta.appendChild(
          createElement('span', 'saved-idea-date', idea.createdAt),
        );

        const copyIdeaBtn = createElement('button', 'saved-idea-copy', 'COPY');
        copyIdeaBtn.type = 'button';
        copyIdeaBtn.addEventListener('click', () => {
          const text = buildFeatureLinks(idea, feedbackConfig).formattedText;
          void copyFn(text).then((copied) => {
            if (!open || !copyIdeaBtn.isConnected) {
              return;
            }
            copyIdeaBtn.textContent = copied ? 'COPIED ✓' : 'ERROR';
            if (copied) {
              deps.onNotice?.('IDEA COPIED TO CLIPBOARD');
            }
            scheduleTimer(() => {
              if (open && copyIdeaBtn.isConnected) {
                copyIdeaBtn.textContent = 'COPY';
              }
            }, 1800);
          });
        });
        rightMeta.appendChild(copyIdeaBtn);

        metaRow.appendChild(rightMeta);
        card.appendChild(metaRow);

        // Safe textContent rendering (prevents XSS)
        card.appendChild(createElement('div', 'saved-idea-title', idea.title));
        if (idea.details) {
          card.appendChild(
            createElement('p', 'saved-idea-details', idea.details),
          );
        }

        savedList.appendChild(card);
      }
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const trimmedTitle = titleInput.value.trim();
      const trimmedDetails = detailsInput.value.trim();

      if (!trimmedTitle) {
        errorEl.textContent = 'Please enter an idea title before saving.';
        errorEl.hidden = false;
        titleInput.focus();
        return;
      }

      errorEl.hidden = true;
      errorEl.textContent = '';

      const draft: FeatureDraft = {
        category: selectedCategory,
        title: trimmedTitle,
        details: trimmedDetails,
      };

      const updatedIdeas = deps.store.addIdea(draft, nowFn());
      const links = buildFeatureLinks(draft, feedbackConfig);
      lastSubmittedDraft = draft;

      titleInput.value = '';
      detailsInput.value = '';
      renderSavedIdeas(updatedIdeas);
      renderExternalLinks();

      void copyFn(links.formattedText).then((copied) => {
        if (!open || !submitBtn.isConnected) {
          return;
        }
        submitBtn.textContent = copied ? 'SAVED & COPIED ✓' : 'SAVED LOCALLY ✓';
        deps.onNotice?.(
          copied ? 'FEATURE IDEA SAVED & COPIED' : 'FEATURE IDEA SAVED LOCALLY',
        );
        scheduleTimer(() => {
          if (open && submitBtn.isConnected) {
            submitBtn.textContent = 'SAVE & COPY IDEA';
          }
        }, 2200);
      });
    });

    renderExternalLinks();
    renderSavedIdeas(deps.store.loadIdeas());
    focusDialogInitial(dialog);
  }

  return {
    openHelp,
    openStats,
    openFeature,
    close,
    isOpen(): boolean {
      return open;
    },
    destroy(): void {
      if (destroyed) {
        return;
      }
      destroyed = true;
      clearTransientTimers();
      open = false;
      previousFocus = null;
      backdrop.removeEventListener('click', onBackdropClick);
      window.removeEventListener('keydown', onDocumentKeyDown);
      if (backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
    },
  };
}
