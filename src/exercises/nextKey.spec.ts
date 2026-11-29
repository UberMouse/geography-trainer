import { describe, expect, it } from 'vitest';
import { isNextKey } from './nextKey';
import { HOLD_HINT } from './TapExercise';

/** A target that is inside `selector`'s element, or inside none of the special ones. */
const inside = (matches: string | null) => ({
  closest: (selector: string) => (matches !== null && selector.split(', ').includes(matches) ? {} : null),
});

const press = (over: Partial<Parameters<typeof isNextKey>[0]> = {}) =>
  isNextKey({
    key: ' ',
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    target: inside(null) as unknown as EventTarget,
    ...over,
  });

describe('[EXR-17, EXR-C07] isNextKey', () => {
  it('Space and Enter are Next, and no other key is', () => {
    expect(press({ key: ' ' })).toBe(true);
    expect(press({ key: 'Enter' })).toBe(true);
    expect(press({ key: 'a' })).toBe(false);
    expect(press({ key: 'Escape' })).toBe(false);
  });

  it('a repeat or a key with Ctrl, Alt or Meta is not', () => {
    expect(press({ repeat: true })).toBe(false);
    expect(press({ ctrlKey: true })).toBe(false);
    expect(press({ altKey: true })).toBe(false);
    expect(press({ metaKey: true })).toBe(false);
  });

  it.each(['button', 'a[href]', 'input', 'textarea', 'select', '[contenteditable]'])(
    'a key aimed inside %s keeps its own job',
    (selector) => {
      expect(press({ target: inside(selector) as unknown as EventTarget })).toBe(false);
    },
  );

  it('a target that is not an element (the document) lets the key through', () => {
    expect(press({ target: {} as EventTarget })).toBe(true);
    expect(press({ target: null })).toBe(true);
  });
});

describe('[EXR-C09] HOLD_HINT', () => {
  it('says to press and hold', () => {
    expect(HOLD_HINT).toBe('Press and hold on the globe to answer.');
  });
});
