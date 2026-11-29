import { describe, expect, it, vi } from 'vitest';
import { createAfterPress } from './useAfterPress';

/** A pointer event with the one field the tracker reads (the unit specs run without a DOM). */
const fire = (target: EventTarget, type: string, pointerId: number) =>
  target.dispatchEvent(Object.assign(new Event(type), { pointerId }));

function setup() {
  const target = new EventTarget();
  return { target, ...createAfterPress(target) };
}

describe('[EXR-C03] createAfterPress', () => {
  it('runs at once when no pointer is down', () => {
    const { afterPress } = setup();
    const fn = vi.fn();
    afterPress(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('waits for the release of the pointer that is down, and runs once', () => {
    const { target, afterPress } = setup();
    const fn = vi.fn();
    fire(target, 'pointerdown', 1);
    afterPress(fn);
    expect(fn).not.toHaveBeenCalled();
    fire(target, 'pointerup', 1);
    expect(fn).toHaveBeenCalledTimes(1);
    fire(target, 'pointerdown', 1);
    fire(target, 'pointerup', 1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('says whether a pointer is down', () => {
    const { target, pressed } = setup();
    expect(pressed()).toBe(false);
    fire(target, 'pointerdown', 1);
    expect(pressed()).toBe(true);
    fire(target, 'pointerup', 1);
    expect(pressed()).toBe(false);
  });

  it('a cancelled pointer releases too', () => {
    const { target, afterPress } = setup();
    const fn = vi.fn();
    fire(target, 'pointerdown', 1);
    afterPress(fn);
    fire(target, 'pointercancel', 1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('with two pointers down it waits for both', () => {
    const { target, afterPress } = setup();
    const fn = vi.fn();
    fire(target, 'pointerdown', 1);
    fire(target, 'pointerdown', 2);
    afterPress(fn);
    fire(target, 'pointerup', 1);
    expect(fn).not.toHaveBeenCalled();
    fire(target, 'pointerup', 2);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('the returned function cancels a waiting run', () => {
    const { target, afterPress } = setup();
    const fn = vi.fn();
    fire(target, 'pointerdown', 1);
    afterPress(fn)();
    fire(target, 'pointerup', 1);
    expect(fn).not.toHaveBeenCalled();
  });

  it('stopping before the release never runs it', () => {
    const { target, afterPress, stop } = setup();
    const fn = vi.fn();
    fire(target, 'pointerdown', 1);
    afterPress(fn);
    stop();
    fire(target, 'pointerup', 1);
    expect(fn).not.toHaveBeenCalled();
  });
});
