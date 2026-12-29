import { APP_CONFIG } from '../config.ts';
import { ALL_MOVES, type Move } from '../engine/types.ts';

export interface ControlsOptions {
  root: HTMLElement;
  onMove: (move: Move) => void;
  onPrimaryAction?: () => void;
  isInputBlocked: () => boolean;
  /** Gates keyboard move shortcuts (e.g., active `'playing'` or `'idle'` fidget mode). */
  isGamePlaying?: () => boolean;
  debounceMs?: number;
  now?: () => number;
}

const PULL_THRESHOLD_PX = 24;
const TWIST_THRESHOLD_PX = 22;
const FLICK_THRESHOLD_PX = 20;
const SUPPRESS_CLICK_WINDOW_MS = 450;

const KEY_TO_MOVE: Readonly<Record<string, Move>> = {
  Space: 'bop',
  Enter: 'bop',
  KeyA: 'twist',
  KeyD: 'twist',
  ArrowLeft: 'twist',
  ArrowRight: 'twist',
  KeyS: 'pull',
  ArrowDown: 'pull',
  KeyW: 'flick',
  ArrowUp: 'flick',
};

interface ActiveDrag {
  move: Move;
  el: HTMLElement;
  pointerId: number | undefined;
  startX: number;
  startY: number;
  triggered: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return Boolean(target.isContentEditable);
}

function isMoveName(value: string | undefined): value is Move {
  return (
    value === 'bop' ||
    value === 'twist' ||
    value === 'pull' ||
    value === 'flick'
  );
}

function getFocusedMove(root: HTMLElement): Move | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || !root.contains(active)) {
    return null;
  }
  const moveEl = active.closest<HTMLElement>('[data-move]');
  const move = moveEl?.dataset.move;
  return isMoveName(move) ? move : null;
}

function isNonMoveInteractiveFocused(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) {
    return false;
  }
  const interactive = active.closest('button, a, [role="button"], [role="switch"]');
  if (!interactive) {
    return false;
  }
  return !interactive.closest('[data-move]');
}

function applyDragVisual(el: HTMLElement, move: Move, dx: number, dy: number): void {
  if (move === 'pull') {
    const offset = clamp(dy, 0, 34);
    el.style.setProperty('--pull-offset', `${Math.round(offset)}px`);
  } else if (move === 'twist') {
    const angle = clamp(dx * 1.6 - dy * 0.6, -55, 55);
    el.style.setProperty('--twist-angle', `${Math.round(angle)}deg`);
  } else if (move === 'flick') {
    const shift = clamp(dx, -22, 22);
    el.style.setProperty('--flick-shift', `${Math.round(shift)}px`);
  }
}

function clearDragVisual(el: HTMLElement, move: Move): void {
  if (move === 'pull') {
    el.style.removeProperty('--pull-offset');
  } else if (move === 'twist') {
    el.style.removeProperty('--twist-angle');
  } else if (move === 'flick') {
    el.style.removeProperty('--flick-shift');
  }
}

function hasCrossedDragThreshold(move: Move, dx: number, dy: number): boolean {
  if (move === 'pull') {
    return dy >= PULL_THRESHOLD_PX;
  }
  if (move === 'twist') {
    return Math.hypot(dx, dy) >= TWIST_THRESHOLD_PX;
  }
  if (move === 'flick') {
    return Math.abs(dx) >= FLICK_THRESHOLD_PX;
  }
  return false;
}

/**
 * Binds triple-input hardware controls (tap/click, physical drag gestures,
 * and keyboard shortcuts) with drag/click de-duplication and debounce protection.
 */
export function bindHardwareControls(options: ControlsOptions): () => void {
  const debounceMs = options.debounceMs ?? APP_CONFIG.debounceMs;
  const now = options.now ?? (() => Date.now());
  const cleanups: Array<() => void> = [];

  const lastFiredAt = new Map<Move, number>();
  const suppressClickUntil = new Map<Move, number>();
  let activeDrag: ActiveDrag | null = null;
  let activeBopEl: HTMLElement | null = null;

  function clearBopPressed(): void {
    if (activeBopEl) {
      activeBopEl.classList.remove('is-dragging');
      activeBopEl = null;
    }
  }

  function triggerMove(move: Move): boolean {
    if (options.isInputBlocked()) {
      return false;
    }
    const timestamp = now();
    const prev = lastFiredAt.get(move);
    if (prev !== undefined && timestamp - prev < debounceMs) {
      return false;
    }
    lastFiredAt.set(move, timestamp);
    options.onMove(move);
    return true;
  }

  function finishDrag(pointerId?: number): void {
    if (!activeDrag) {
      return;
    }
    if (
      pointerId !== undefined &&
      activeDrag.pointerId !== undefined &&
      pointerId !== activeDrag.pointerId
    ) {
      return;
    }

    const drag = activeDrag;
    activeDrag = null;

    drag.el.classList.remove('is-dragging');
    clearDragVisual(drag.el, drag.move);

    if (drag.pointerId !== undefined) {
      try {
        drag.el.releasePointerCapture?.(drag.pointerId);
      } catch {
        // Ignore capture release errors on detached or non-captured pointers.
      }
    }

    if (drag.triggered) {
      suppressClickUntil.set(drag.move, now() + SUPPRESS_CLICK_WINDOW_MS);
    }
  }

  function handlePointerMove(event: PointerEvent): void {
    if (!activeDrag) {
      return;
    }
    if (
      activeDrag.pointerId !== undefined &&
      event.pointerId !== undefined &&
      event.pointerId !== activeDrag.pointerId
    ) {
      return;
    }

    const dx = event.clientX - activeDrag.startX;
    const dy = event.clientY - activeDrag.startY;
    applyDragVisual(activeDrag.el, activeDrag.move, dx, dy);

    if (
      !activeDrag.triggered &&
      hasCrossedDragThreshold(activeDrag.move, dx, dy)
    ) {
      activeDrag.triggered = true;
      suppressClickUntil.set(
        activeDrag.move,
        now() + SUPPRESS_CLICK_WINDOW_MS
      );
      triggerMove(activeDrag.move);
    }
  }

  function handlePointerUp(event: PointerEvent): void {
    clearBopPressed();
    finishDrag(event.pointerId);
  }

  for (const move of ALL_MOVES) {
    const el = options.root.querySelector<HTMLElement>(`[data-move="${move}"]`);
    if (!el) {
      continue;
    }

    const onPointerDown = (event: PointerEvent): void => {
      if (options.isInputBlocked()) {
        return;
      }
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }

      // Starting a new press clears any stale trailing-click suppression
      suppressClickUntil.delete(move);

      if (move === 'bop') {
        activeBopEl = el;
        el.classList.add('is-dragging');
        return;
      }

      activeDrag = {
        move,
        el,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        triggered: false,
      };
      el.classList.add('is-dragging');

      if (event.pointerId !== undefined) {
        try {
          el.setPointerCapture?.(event.pointerId);
        } catch {
          // jsdom or synthetic pointer events may not support pointer capture.
        }
      }
    };

    const onElementPointerUp = (): void => {
      if (move === 'bop') {
        clearBopPressed();
      }
    };

    const onClick = (event: MouseEvent): void => {
      if (options.isInputBlocked()) {
        return;
      }
      const suppressUntil = suppressClickUntil.get(move);
      if (suppressUntil !== undefined) {
        suppressClickUntil.delete(move);
        if (now() <= suppressUntil) {
          event.preventDefault();
          return;
        }
      }
      triggerMove(move);
    };

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointerup', onElementPointerUp);
    el.addEventListener('pointercancel', onElementPointerUp);
    el.addEventListener('pointerleave', onElementPointerUp);
    el.addEventListener('click', onClick);

    cleanups.push(() => {
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointerup', onElementPointerUp);
      el.removeEventListener('pointercancel', onElementPointerUp);
      el.removeEventListener('pointerleave', onElementPointerUp);
      el.removeEventListener('click', onClick);
      el.classList.remove('is-dragging');
      clearDragVisual(el, move);
    });
  }

  window.addEventListener('pointermove', handlePointerMove);
  window.addEventListener('pointerup', handlePointerUp);
  window.addEventListener('pointercancel', handlePointerUp);
  cleanups.push(() => {
    window.removeEventListener('pointermove', handlePointerMove);
    window.removeEventListener('pointerup', handlePointerUp);
    window.removeEventListener('pointercancel', handlePointerUp);
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (options.isInputBlocked()) {
      return;
    }
    if (
      isEditableElement(event.target) ||
      isEditableElement(document.activeElement)
    ) {
      return;
    }

    if (event.code === 'KeyR') {
      if (options.onPrimaryAction) {
        event.preventDefault();
        options.onPrimaryAction();
      }
      return;
    }

    const move = KEY_TO_MOVE[event.code];
    if (!move) {
      return;
    }

    const isActivateKey = event.code === 'Space' || event.code === 'Enter';
    if (isActivateKey && isNonMoveInteractiveFocused()) {
      return;
    }

    const playing = options.isGamePlaying ? options.isGamePlaying() : true;
    if (!playing) {
      return;
    }

    const focusedMove = isActivateKey ? getFocusedMove(options.root) : null;
    const effectiveMove = focusedMove ?? move;

    event.preventDefault();
    triggerMove(effectiveMove);
  };

  window.addEventListener('keydown', onKeyDown);
  cleanups.push(() => {
    window.removeEventListener('keydown', onKeyDown);
  });

  return () => {
    activeDrag = null;
    clearBopPressed();
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
