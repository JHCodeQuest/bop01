import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Move } from '../src/engine/types.ts';
import { bindHardwareControls } from '../src/ui/controls.ts';

function buildFixture(): {
  root: HTMLDivElement;
  bop: HTMLButtonElement;
  twist: HTMLButtonElement;
  pull: HTMLButtonElement;
  flick: HTMLButtonElement;
  auxButton: HTMLButtonElement;
  input: HTMLInputElement;
  textarea: HTMLTextAreaElement;
  select: HTMLSelectElement;
} {
  const root = document.createElement('div');
  root.innerHTML = `
    <button type="button" data-move="bop">BOP</button>
    <button type="button" data-move="twist">TWIST</button>
    <button type="button" data-move="pull">PULL</button>
    <button type="button" data-move="flick">FLICK</button>
    <button type="button" data-action="mute">MUTE</button>
    <input type="text" id="idea-title" />
    <textarea id="idea-details"></textarea>
    <select id="idea-cat"><option value="a">A</option></select>
  `;
  document.body.appendChild(root);

  return {
    root,
    bop: root.querySelector('[data-move="bop"]') as HTMLButtonElement,
    twist: root.querySelector('[data-move="twist"]') as HTMLButtonElement,
    pull: root.querySelector('[data-move="pull"]') as HTMLButtonElement,
    flick: root.querySelector('[data-move="flick"]') as HTMLButtonElement,
    auxButton: root.querySelector('[data-action="mute"]') as HTMLButtonElement,
    input: root.querySelector('#idea-title') as HTMLInputElement,
    textarea: root.querySelector('#idea-details') as HTMLTextAreaElement,
    select: root.querySelector('#idea-cat') as HTMLSelectElement,
  };
}

function makePointerEvent(
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  coords: { clientX: number; clientY: number; pointerId?: number; button?: number }
): Event {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: coords.clientX,
    clientY: coords.clientY,
    button: coords.button ?? 0,
  });
  Object.defineProperty(event, 'pointerId', {
    value: coords.pointerId ?? 1,
    configurable: true,
  });
  Object.defineProperty(event, 'pointerType', {
    value: 'touch',
    configurable: true,
  });
  return event;
}

describe('bindHardwareControls', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('fires onMove when clicking each of the 4 [data-move] controls', () => {
    const fixture = buildFixture();
    const moves: Move[] = [];
    let time = 1000;

    const unbind = bindHardwareControls({
      root: fixture.root,
      onMove: (move) => moves.push(move),
      isInputBlocked: () => false,
      now: () => time,
    });

    fixture.bop.click();
    fixture.twist.click();
    fixture.pull.click();
    fixture.flick.click();

    expect(moves).toEqual(['bop', 'twist', 'pull', 'flick']);
    unbind();
  });

  it('fires pull, twist, and flick drag gestures once past threshold and suppresses trailing pointerup/click', () => {
    const fixture = buildFixture();
    const moves: Move[] = [];
    let time = 1000;

    const unbind = bindHardwareControls({
      root: fixture.root,
      onMove: (move) => moves.push(move),
      isInputBlocked: () => false,
      now: () => time,
    });

    // PULL drag >= 24px down
    fixture.pull.dispatchEvent(
      makePointerEvent('pointerdown', { clientX: 100, clientY: 100 })
    );
    fixture.pull.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 100, clientY: 112 })
    );
    expect(moves).toEqual([]);
    expect(fixture.pull.style.getPropertyValue('--pull-offset')).not.toBe('');

    fixture.pull.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 100, clientY: 126 })
    );
    expect(moves).toEqual(['pull']);

    // Further movement, pointerup, and trailing click must NOT double-fire
    fixture.pull.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 100, clientY: 140 })
    );
    fixture.pull.dispatchEvent(
      makePointerEvent('pointerup', { clientX: 100, clientY: 140 })
    );
    time += 200; // even past debounceMs, trailing click from same drag must be suppressed
    fixture.pull.click();
    expect(moves).toEqual(['pull']);
    expect(fixture.pull.style.getPropertyValue('--pull-offset')).toBe('');

    // TWIST drag hypot >= 22px
    time += 200;
    fixture.twist.dispatchEvent(
      makePointerEvent('pointerdown', { clientX: 50, clientY: 50 })
    );
    fixture.twist.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 66, clientY: 66 }) // hypot ~ 22.6
    );
    expect(moves).toEqual(['pull', 'twist']);
    expect(fixture.twist.style.getPropertyValue('--twist-angle')).not.toBe('');
    fixture.twist.dispatchEvent(
      makePointerEvent('pointerup', { clientX: 66, clientY: 66 })
    );
    time += 200;
    fixture.twist.click();
    expect(moves).toEqual(['pull', 'twist']);
    expect(fixture.twist.style.getPropertyValue('--twist-angle')).toBe('');

    // FLICK drag abs(dx) >= 20px
    time += 200;
    fixture.flick.dispatchEvent(
      makePointerEvent('pointerdown', { clientX: 80, clientY: 80 })
    );
    fixture.flick.dispatchEvent(
      makePointerEvent('pointermove', { clientX: 59, clientY: 82 }) // abs(dx) = 21
    );
    expect(moves).toEqual(['pull', 'twist', 'flick']);
    expect(fixture.flick.style.getPropertyValue('--flick-shift')).not.toBe('');
    fixture.flick.dispatchEvent(
      makePointerEvent('pointerup', { clientX: 59, clientY: 82 })
    );
    time += 200;
    fixture.flick.click();
    expect(moves).toEqual(['pull', 'twist', 'flick']);
    expect(fixture.flick.style.getPropertyValue('--flick-shift')).toBe('');

    unbind();
  });

  it('ignores rapid duplicate taps within the 80 ms debounce window and accepts taps after', () => {
    const fixture = buildFixture();
    const moves: Move[] = [];
    let time = 0;

    const unbind = bindHardwareControls({
      root: fixture.root,
      onMove: (move) => moves.push(move),
      isInputBlocked: () => false,
      debounceMs: 80,
      now: () => time,
    });

    fixture.bop.click();
    time = 40;
    fixture.bop.click();
    time = 79;
    fixture.bop.click();
    expect(moves).toEqual(['bop']);

    time = 80;
    fixture.bop.click();
    expect(moves).toEqual(['bop', 'bop']);

    unbind();
  });

  it('maps keyboard shortcuts to moves and KeyR to onPrimaryAction when unblocked and playing', () => {
    const fixture = buildFixture();
    const moves: Move[] = [];
    const onPrimaryAction = vi.fn();
    let time = 1000;

    const unbind = bindHardwareControls({
      root: fixture.root,
      onMove: (move) => moves.push(move),
      onPrimaryAction,
      isInputBlocked: () => false,
      isGamePlaying: () => true,
      now: () => time,
    });

    const cases: Array<[string, Move]> = [
      ['Space', 'bop'],
      ['Enter', 'bop'],
      ['KeyA', 'twist'],
      ['KeyD', 'twist'],
      ['ArrowLeft', 'twist'],
      ['ArrowRight', 'twist'],
      ['KeyS', 'pull'],
      ['ArrowDown', 'pull'],
      ['KeyW', 'flick'],
      ['ArrowUp', 'flick'],
    ];

    for (const [code, expectedMove] of cases) {
      time += 100;
      const ev = new KeyboardEvent('keydown', {
        code,
        bubbles: true,
        cancelable: true,
      });
      window.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
      expect(moves[moves.length - 1]).toBe(expectedMove);
    }

    const rEvent = new KeyboardEvent('keydown', {
      code: 'KeyR',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(rEvent);
    expect(rEvent.defaultPrevented).toBe(true);
    expect(onPrimaryAction).toHaveBeenCalledTimes(1);

    unbind();
  });

  it('ignores keyboard shortcuts when blocked, non-playing, repeated, modified, or focused in form fields', () => {
    const fixture = buildFixture();
    const moves: Move[] = [];
    const onPrimaryAction = vi.fn();
    let blocked = true;
    let playing = true;
    let time = 1000;

    const unbind = bindHardwareControls({
      root: fixture.root,
      onMove: (move) => moves.push(move),
      onPrimaryAction,
      isInputBlocked: () => blocked,
      isGamePlaying: () => playing,
      now: () => time,
    });

    // Blocked ignores moves, KeyR, and pointer clicks
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
    fixture.bop.click();
    expect(moves).toEqual([]);
    expect(onPrimaryAction).not.toHaveBeenCalled();

    // Unblocked but not playing: move keys ignored, KeyR allowed
    blocked = false;
    playing = false;
    time += 100;
    const spaceWhileIdle = new KeyboardEvent('keydown', {
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(spaceWhileIdle);
    expect(moves).toEqual([]);
    expect(spaceWhileIdle.defaultPrevented).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }));
    expect(onPrimaryAction).toHaveBeenCalledTimes(1);

    // Playing again, but repeat / modifier / form inputs must be ignored
    playing = true;
    time += 100;
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Space', repeat: true, bubbles: true })
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyA', ctrlKey: true, bubbles: true })
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyW', metaKey: true, bubbles: true })
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyS', altKey: true, bubbles: true })
    );

    fixture.input.focus();
    fixture.input.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Space', bubbles: true })
    );
    fixture.input.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true })
    );

    fixture.textarea.focus();
    fixture.textarea.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyW', bubbles: true })
    );

    fixture.select.focus();
    fixture.select.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'ArrowDown', bubbles: true })
    );

    // Non-move button focused: Space/Enter must not be intercepted
    fixture.auxButton.focus();
    const enterOnAux = new KeyboardEvent('keydown', {
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    fixture.auxButton.dispatchEvent(enterOnAux);
    expect(enterOnAux.defaultPrevented).toBe(false);

    expect(moves).toEqual([]);
    expect(onPrimaryAction).toHaveBeenCalledTimes(1);

    unbind();
  });

  it('triggers the focused non-bop move once on Space/Enter instead of hijacking it as bop', () => {
    const fixture = buildFixture();
    const moves: Move[] = [];
    let time = 1000;

    const unbind = bindHardwareControls({
      root: fixture.root,
      onMove: (move) => moves.push(move),
      isInputBlocked: () => false,
      isGamePlaying: () => true,
      now: () => time,
    });

    fixture.pull.focus();
    const spaceEv = new KeyboardEvent('keydown', {
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    fixture.pull.dispatchEvent(spaceEv);
    expect(spaceEv.defaultPrevented).toBe(true);
    expect(moves).toEqual(['pull']);

    time += 100;
    const enterEv = new KeyboardEvent('keydown', {
      code: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    fixture.pull.dispatchEvent(enterEv);
    expect(enterEv.defaultPrevented).toBe(true);
    expect(moves).toEqual(['pull', 'pull']);

    time += 100;
    fixture.twist.focus();
    fixture.twist.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true })
    );
    expect(moves).toEqual(['pull', 'pull', 'twist']);

    time += 100;
    fixture.flick.focus();
    fixture.flick.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Enter', bubbles: true, cancelable: true })
    );
    expect(moves).toEqual(['pull', 'pull', 'twist', 'flick']);

    unbind();
  });

  it('clears .is-dragging on bop when pointer slides off or releases on window', () => {
    const fixture = buildFixture();
    const unbind = bindHardwareControls({
      root: fixture.root,
      onMove: () => {},
      isInputBlocked: () => false,
      now: () => 1000,
    });

    fixture.bop.dispatchEvent(
      makePointerEvent('pointerdown', { clientX: 20, clientY: 20 })
    );
    expect(fixture.bop.classList.contains('is-dragging')).toBe(true);

    // Release happens on window after sliding off the bop button
    window.dispatchEvent(
      makePointerEvent('pointerup', { clientX: 220, clientY: 220 })
    );
    expect(fixture.bop.classList.contains('is-dragging')).toBe(false);

    unbind();
  });

  it('detaches all listeners when cleanup function is called', () => {
    const fixture = buildFixture();
    const moves: Move[] = [];
    const unbind = bindHardwareControls({
      root: fixture.root,
      onMove: (move) => moves.push(move),
      isInputBlocked: () => false,
      isGamePlaying: () => true,
      now: () => 5000,
    });

    unbind();

    fixture.bop.click();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    expect(moves).toEqual([]);
  });
});
