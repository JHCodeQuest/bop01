import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameSnapshot } from '../src/engine/game.ts';
import { formatShareCard } from '../src/engine/share.ts';
import type { LifetimeStats, Move } from '../src/engine/types.ts';
import { createStorage, type StorageLike } from '../src/storage/store.ts';
import { bindHardwareControls } from '../src/ui/controls.ts';
import {
  buildFeatureLinks,
  createModalManager,
  formatCountdownToMidnight,
} from '../src/ui/modals.ts';

function createMemoryBackend(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) ?? null) : null),
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function makeCompletedSnapshot(
  overrides: Partial<GameSnapshot> = {},
): GameSnapshot {
  return {
    mode: 'daily',
    dateStr: '29/12/2026',
    puzzleNumber: 1,
    sequence: [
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
    ],
    phase: 'won',
    hardMode: true,
    hardModeLocked: true,
    attemptIndex: 2,
    stepIndex: 10,
    attempts: [
      { reached: 4, won: false },
      { reached: 10, won: true },
    ],
    winTimeMs: 8900,
    lastWrongStep: null,
    ...overrides,
  };
}

function makeStats(overrides: Partial<LifetimeStats> = {}): LifetimeStats {
  return {
    played: 10,
    won: 8,
    currentStreak: 3,
    maxStreak: 5,
    lastCompletedDate: '29/12/2026',
    distribution: {
      '1': 1,
      '2': 3,
      '3': 2,
      '4': 1,
      '5': 1,
      X: 2,
    },
    ...overrides,
  };
}

describe('buildFeatureLinks', () => {
  it('builds formatted text and conditional GitHub, mailto, and form links', () => {
    const links = buildFeatureLinks(
      {
        category: 'New Move',
        title: '  Spin Dial  ',
        details: '  Add a 360-degree scrub wheel.  ',
      },
      {
        githubRepo: '/acme/bop01/',
        email: ' ideas@bop01.dev ',
        formUrl: ' https://forms.example.com/bop01 ',
      },
    );

    expect(links.formattedText).toBe(
      '[BOP//01 Feature Idea — New Move]\nTitle: Spin Dial\nDetails: Add a 360-degree scrub wheel.',
    );

    expect(links.githubUrl).toBe(
      `https://github.com/acme/bop01/issues/new?title=${encodeURIComponent(
        '[New Move] Spin Dial',
      )}&body=${encodeURIComponent(links.formattedText)}&labels=feature-request`,
    );

    expect(links.mailtoUrl).toBe(
      `mailto:ideas@bop01.dev?subject=${encodeURIComponent(
        'BOP//01 Feature Idea: Spin Dial',
      )}&body=${encodeURIComponent(links.formattedText)}`,
    );

    expect(links.formUrl).toBe('https://forms.example.com/bop01');
  });

  it('uses "(none)" for blank details and returns null for unconfigured external links', () => {
    const links = buildFeatureLinks(
      {
        category: 'Game Mode',
        title: 'Zen Mode',
        details: '   ',
      },
      {
        githubRepo: '   ',
        email: '',
        formUrl: ' ',
      },
    );

    expect(links.formattedText).toBe(
      '[BOP//01 Feature Idea — Game Mode]\nTitle: Zen Mode\nDetails: (none)',
    );
    expect(links.githubUrl).toBeNull();
    expect(links.mailtoUrl).toBeNull();
    expect(links.formUrl).toBeNull();
  });
});

describe('formatCountdownToMidnight', () => {
  it('formats remaining local time until next midnight as zero-padded HH:MM:SS', () => {
    expect(formatCountdownToMidnight(new Date(2026, 11, 29, 23, 59, 15))).toBe(
      '00:00:45',
    );
    expect(formatCountdownToMidnight(new Date(2026, 11, 29, 23, 59, 59))).toBe(
      '00:00:01',
    );
    expect(formatCountdownToMidnight(new Date(2026, 11, 29, 14, 30, 5))).toBe(
      '09:29:55',
    );
    expect(formatCountdownToMidnight(new Date(2026, 11, 29, 0, 0, 0))).toBe(
      '24:00:00',
    );
  });
});

describe('createModalManager', () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('validates Suggest a Feature form, saves idea, copies formatted text, and safely renders saved ideas', async () => {
    const store = createStorage(createMemoryBackend());
    const addIdeaSpy = vi.spyOn(store, 'addIdea');
    const copyText = vi.fn(async () => true);
    const onNotice = vi.fn();
    const fixedNow = new Date(2026, 11, 29, 12, 0, 0);

    const modals = createModalManager(document.body, {
      store,
      copyText,
      now: () => fixedNow,
      onNotice,
      feedbackConfig: {
        githubRepo: 'acme/bop01',
        email: 'hi@bop01.dev',
        formUrl: 'https://forms.example.com/bop01',
      },
    });

    modals.openFeature();
    expect(modals.isOpen()).toBe(true);

    const form = document.querySelector<HTMLFormElement>('form[data-role="feature-form"]')!;
    const titleInput = document.querySelector<HTMLInputElement>('[data-role="feature-title"]')!;
    const detailsInput = document.querySelector<HTMLTextAreaElement>('[data-role="feature-details"]')!;
    const errorEl = document.querySelector<HTMLElement>('[data-role="feature-error"]')!;

    // Blank submission shows inline error and does not persist or copy
    titleInput.value = '   ';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    expect(errorEl.hidden).toBe(false);
    expect(errorEl.textContent?.trim().length).toBeGreaterThan(0);
    expect(addIdeaSpy).not.toHaveBeenCalled();
    expect(copyText).not.toHaveBeenCalled();
    expect(modals.isOpen()).toBe(true);

    // Select a different category and submit an XSS-laden title/details
    const modePill = document.querySelector<HTMLButtonElement>('[data-category="Sound / Look"]')!;
    modePill.click();

    const unsafeTitle = '8-Bit <img src=x onerror=alert(1)> Theme';
    const unsafeDetails = '<script>window.__xss=1</script> Warm CRT glow';
    titleInput.value = unsafeTitle;
    detailsInput.value = unsafeDetails;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    // Flush async copyText microtask
    await Promise.resolve();
    await Promise.resolve();

    expect(errorEl.hidden).toBe(true);
    expect(addIdeaSpy).toHaveBeenCalledTimes(1);
    expect(addIdeaSpy).toHaveBeenCalledWith(
      {
        category: 'Sound / Look',
        title: unsafeTitle,
        details: unsafeDetails,
      },
      fixedNow,
    );

    const expectedFormatted = buildFeatureLinks({
      category: 'Sound / Look',
      title: unsafeTitle,
      details: unsafeDetails,
    }).formattedText;
    expect(copyText).toHaveBeenCalledWith(expectedFormatted);
    expect(onNotice).toHaveBeenCalled();

    const submitBtn = document.querySelector<HTMLButtonElement>('[data-action="save-feature"]')!;
    expect(submitBtn.textContent).toContain('SAVED & COPIED');

    // Saved ideas list renders text safely without injecting HTML elements
    const savedList = document.querySelector<HTMLElement>('[data-role="saved-ideas-list"]')!;
    expect(savedList.querySelector('img')).toBeNull();
    expect(savedList.querySelector('script')).toBeNull();
    expect(savedList.textContent).toContain(unsafeTitle);
    expect(savedList.textContent).toContain(unsafeDetails);
    expect(savedList.textContent).toContain('29/12/2026');
    expect(savedList.textContent).toContain('Sound / Look');

    // External links appear when configured
    const ghLink = document.querySelector<HTMLAnchorElement>('[data-action="feature-github"]');
    const mailLink = document.querySelector<HTMLAnchorElement>('[data-action="feature-email"]');
    const formLink = document.querySelector<HTMLAnchorElement>('[data-action="feature-form"]');
    expect(ghLink?.getAttribute('target')).toBe('_blank');
    expect(ghLink?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(ghLink?.href).toContain('https://github.com/acme/bop01/issues/new');
    expect(mailLink?.href).toContain('mailto:hi@bop01.dev');
    expect(formLink?.href).toBe('https://forms.example.com/bop01');

    modals.destroy();
  });

  it('renders Stats & Share Card on completed daily, copies exact share text, ticks countdown, and transitions to Feature modal', async () => {
    vi.useFakeTimers();
    const store = createStorage(createMemoryBackend());
    const copyText = vi.fn(async () => true);
    const nativeShare = vi.fn(async () => {});
    const onNotice = vi.fn();
    const onShareCopy = vi.fn();
    const onPlayPractice = vi.fn();
    let currentTime = new Date(2026, 11, 29, 23, 59, 15);

    const modals = createModalManager(document.body, {
      store,
      deployUrl: 'https://bop01.pages.dev',
      copyText,
      nativeShare,
      now: () => currentTime,
      onNotice,
      onShareCopy,
      onPlayPractice,
    });

    const snapshot = makeCompletedSnapshot();
    const stats = makeStats();
    const expectedShareCard = formatShareCard({
      puzzleNumber: snapshot.puzzleNumber,
      attempts: snapshot.attempts,
      sequenceLength: snapshot.sequence.length,
      won: true,
      hardMode: true,
      winTimeMs: snapshot.winTimeMs,
      url: 'https://bop01.pages.dev',
    });

    modals.openStats(snapshot, stats);
    expect(modals.isOpen()).toBe(true);

    // Exact share card text rendered
    const previewEl = document.querySelector<HTMLElement>('[data-role="share-card-preview"]')!;
    expect(previewEl.textContent).toBe(expectedShareCard);

    // Countdown renders and ticks every 1s
    const countdownEl = document.querySelector<HTMLElement>('[data-role="next-daily-countdown"]')!;
    expect(countdownEl.textContent).toBe('00:00:45');
    currentTime = new Date(2026, 11, 29, 23, 59, 16);
    vi.advanceTimersByTime(1000);
    expect(countdownEl.textContent).toBe('00:00:44');

    // Copy result button copies exact share card and updates label to COPIED ✓
    const copyBtn = document.querySelector<HTMLButtonElement>('[data-action="copy-result"]')!;
    copyBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(copyText).toHaveBeenCalledWith(expectedShareCard);
    expect(copyBtn.textContent).toContain('COPIED ✓');
    expect(onShareCopy).toHaveBeenCalledTimes(1);
    expect(onNotice).toHaveBeenCalledWith('RESULT COPIED TO CLIPBOARD');

    // Native share button works when provided
    const shareBtn = document.querySelector<HTMLButtonElement>('[data-action="native-share"]')!;
    shareBtn.click();
    await Promise.resolve();
    expect(nativeShare).toHaveBeenCalledWith({
      title: 'BOP//01 #1',
      text: expectedShareCard,
    });

    // Clicking + SUGGEST A FEATURE transitions directly into Feature modal
    const featureCta = document.querySelector<HTMLButtonElement>(
      '[data-action="open-feature-from-stats"]',
    )!;
    featureCta.click();
    expect(modals.isOpen()).toBe(true);
    expect(document.querySelector('[data-role="feature-title"]')).not.toBeNull();

    // Re-open stats and click Practice Mode CTA
    modals.openStats(snapshot, stats);
    const practiceBtn = document.querySelector<HTMLButtonElement>('[data-action="play-practice"]')!;
    practiceBtn.click();
    expect(modals.isOpen()).toBe(false);
    expect(onPlayPractice).toHaveBeenCalledTimes(1);

    modals.destroy();
  });

  it('manages dialog accessibility, Escape/backdrop close, focus restore, and blocks game shortcuts while open', () => {
    const store = createStorage(createMemoryBackend());
    const deckRoot = document.createElement('div');
    deckRoot.innerHTML = `
      <button type="button" id="help-trigger">?</button>
      <button type="button" data-move="bop">BOP</button>
      <button type="button" data-move="twist">TWIST</button>
      <button type="button" data-move="pull">PULL</button>
      <button type="button" data-move="flick">FLICK</button>
    `;
    document.body.appendChild(deckRoot);

    const trigger = document.getElementById('help-trigger') as HTMLButtonElement;
    const moves: Move[] = [];
    const onPrimary = vi.fn();

    const modals = createModalManager(document.body, { store });
    const unbindControls = bindHardwareControls({
      root: deckRoot,
      onMove: (move) => moves.push(move),
      onPrimaryAction: onPrimary,
      isInputBlocked: () => modals.isOpen(),
      isGamePlaying: () => true,
      now: () => 5000,
    });

    trigger.focus();
    modals.openHelp();
    expect(modals.isOpen()).toBe(true);

    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)?.textContent).toContain('HOW TO PLAY');

    // Review Focus #4: keyboard shortcuts blocked while modal is open
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
    expect(moves).toEqual([]);
    expect(onPrimary).not.toHaveBeenCalled();

    // Clicking inside the dialog does NOT close it
    dialog.click();
    expect(modals.isOpen()).toBe(true);

    // Pressing Escape closes modal and restores focus to trigger
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );
    expect(modals.isOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);

    // After closing, keyboard shortcuts work again
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true }));
    expect(moves).toEqual(['flick']);

    // Backdrop click also closes modal
    modals.openHelp();
    expect(modals.isOpen()).toBe(true);
    const backdrop = document.querySelector<HTMLElement>('.bop-modal-backdrop')!;
    backdrop.click();
    expect(modals.isOpen()).toBe(false);

    // destroy() removes backdrop and detaches listeners cleanly
    modals.openHelp();
    modals.destroy();
    expect(modals.isOpen()).toBe(false);
    expect(document.querySelector('.bop-modal-backdrop')).toBeNull();

    unbindControls();
  });

  it('shows in-progress summary without share card before daily completes, and X/5 share card on loss', () => {
    const store = createStorage(createMemoryBackend());
    const modals = createModalManager(document.body, {
      store,
      deployUrl: 'https://bop01.pages.dev',
      nativeShare: null,
    });

    const stats = makeStats();
    const inProgress = makeCompletedSnapshot({
      phase: 'attempt_failed',
      attempts: [{ reached: 5, won: false }],
      winTimeMs: null,
    });

    modals.openStats(inProgress, stats);
    expect(document.querySelector('[data-role="share-card-preview"]')).toBeNull();
    expect(document.querySelector('[data-action="copy-result"]')).toBeNull();
    expect(document.querySelector('.stats-banner')?.textContent).toContain('1/5 TRIES USED');

    const lost = makeCompletedSnapshot({
      phase: 'lost',
      hardMode: false,
      attempts: [
        { reached: 2, won: false },
        { reached: 4, won: false },
        { reached: 6, won: false },
        { reached: 8, won: false },
        { reached: 9, won: false },
      ],
      winTimeMs: null,
    });

    modals.openStats(lost, stats);
    const preview = document.querySelector<HTMLElement>('[data-role="share-card-preview"]')!;
    expect(preview.textContent).toContain('BOP//01 #1 — X/5');
    expect(document.querySelector('[data-action="native-share"]')).toBeNull();

    modals.destroy();
  });
});
