import { describe, expect, it, vi } from 'vitest';
import {
  createA11yFeedback,
  type SpeechSynthesisLike,
} from '../src/audio/a11y.ts';
import type { A11ySettings, Move } from '../src/engine/types.ts';

function makeSettings(overrides: Partial<A11ySettings> = {}): A11ySettings {
  return {
    voiceCallouts: false,
    highContrast: false,
    slowPlayback: false,
    reducedMotion: false,
    haptics: true,
    ...overrides,
  };
}

describe('createA11yFeedback', () => {
  it('speaks canonical move names and cancels pending speech when voiceCallouts is enabled', () => {
    const cancel = vi.fn();
    const speak = vi.fn();
    const speech: SpeechSynthesisLike = { cancel, speak };
    const createUtterance = vi.fn((text: string) => ({ text }));

    const feedback = createA11yFeedback({
      settings: makeSettings({ voiceCallouts: true }),
      speech,
      createUtterance,
      vibrate: null,
    });

    const expected: Array<[Move, string]> = [
      ['bop', 'Bop'],
      ['twist', 'Twist'],
      ['pull', 'Pull'],
      ['flick', 'Flick'],
    ];

    for (const [move, label] of expected) {
      feedback.speakMove(move);
      expect(createUtterance).toHaveBeenLastCalledWith(label);
      expect(speak).toHaveBeenLastCalledWith({ text: label });
    }

    expect(cancel).toHaveBeenCalledTimes(4);
    expect(speak).toHaveBeenCalledTimes(4);
  });

  it('speaks status phrases when voiceCallouts is enabled and ignores blank strings', () => {
    const cancel = vi.fn();
    const speak = vi.fn();
    const feedback = createA11yFeedback({
      settings: makeSettings({ voiceCallouts: true }),
      speech: { cancel, speak },
      createUtterance: (text) => ({ text }),
      vibrate: null,
    });

    feedback.speakStatus('   ');
    expect(cancel).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();

    feedback.speakStatus('Your turn');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith({ text: 'Your turn' });

    feedback.stopSpeech();
    expect(cancel).toHaveBeenCalledTimes(2);
  });

  it('does nothing for speech when voiceCallouts is disabled', () => {
    const cancel = vi.fn();
    const speak = vi.fn();
    const feedback = createA11yFeedback({
      settings: makeSettings({ voiceCallouts: false }),
      speech: { cancel, speak },
      createUtterance: (text) => ({ text }),
      vibrate: null,
    });

    feedback.speakMove('bop');
    feedback.speakStatus('Combo cleared');

    expect(cancel).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
  });

  it('triggers distinct haptic vibration patterns when haptics is enabled and no-ops when disabled', () => {
    const vibrate = vi.fn();
    const feedback = createA11yFeedback({
      settings: makeSettings({ haptics: true }),
      speech: null,
      vibrate,
    });

    feedback.vibrateMove('bop');
    feedback.vibrateMove('twist');
    feedback.vibrateMove('pull');
    feedback.vibrateMove('flick');
    feedback.vibrateError();
    feedback.vibrateWin();

    expect(vibrate.mock.calls).toEqual([
      [22],
      [[15, 25, 15]],
      [35],
      [12],
      [[40, 35, 60]],
      [[25, 30, 25, 30, 50]],
    ]);

    vibrate.mockClear();
    feedback.setSettings(makeSettings({ haptics: false }));

    feedback.vibrateMove('bop');
    feedback.vibrateError();
    feedback.vibrateWin();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('updates voiceCallouts dynamically via setSettings without keeping external references', () => {
    const cancel = vi.fn();
    const speak = vi.fn();
    const settings = makeSettings({ voiceCallouts: false });
    const feedback = createA11yFeedback({
      settings,
      speech: { cancel, speak },
      createUtterance: (text) => ({ text }),
      vibrate: null,
    });

    settings.voiceCallouts = true;
    feedback.speakMove('pull');
    expect(speak).not.toHaveBeenCalled();

    feedback.setSettings(makeSettings({ voiceCallouts: true }));
    feedback.speakMove('pull');
    expect(speak).toHaveBeenCalledWith({ text: 'Pull' });
  });

  it('never throws when speech/vibrate APIs are missing or throw errors', () => {
    const nullFeedback = createA11yFeedback({
      settings: makeSettings({ voiceCallouts: true, haptics: true }),
      speech: null,
      vibrate: null,
    });

    expect(() => {
      nullFeedback.speakMove('bop');
      nullFeedback.speakStatus('Ready');
      nullFeedback.stopSpeech();
      nullFeedback.vibrateMove('twist');
      nullFeedback.vibrateError();
      nullFeedback.vibrateWin();
    }).not.toThrow();

    const throwingFeedback = createA11yFeedback({
      settings: makeSettings({ voiceCallouts: true, haptics: true }),
      speech: {
        cancel() {
          throw new Error('Speech cancel failed');
        },
        speak() {
          throw new Error('Speech speak failed');
        },
      },
      createUtterance: (text) => ({ text }),
      vibrate: () => {
        throw new Error('Vibration blocked');
      },
    });

    expect(() => {
      throwingFeedback.speakMove('flick');
      throwingFeedback.speakStatus('Error');
      throwingFeedback.stopSpeech();
      throwingFeedback.vibrateMove('pull');
      throwingFeedback.vibrateError();
      throwingFeedback.vibrateWin();
    }).not.toThrow();
  });
});
