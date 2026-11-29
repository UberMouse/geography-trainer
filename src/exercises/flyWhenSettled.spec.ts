import { describe, expect, it, vi } from 'vitest';
import { flyWhenSettled } from './flyWhenSettled';

/** Fakes the two waits: `release()` ends the press, `settle()` ends the movement. */
function setup(state: { down: boolean }) {
  const pressWaits = new Set<() => void>();
  const stillWaits = new Set<() => void>();
  const fly = vi.fn();
  const stop = flyWhenSettled({
    afterPress: (fn) => {
      if (!state.down) {
        fn();
        return () => {};
      }
      pressWaits.add(fn);
      return () => void pressWaits.delete(fn);
    },
    whenStill: (fn) => {
      stillWaits.add(fn);
      return () => void stillWaits.delete(fn);
    },
    pressed: () => state.down,
    fly,
  });
  const run = (waits: Set<() => void>) => {
    const fns = [...waits];
    waits.clear();
    fns.forEach((fn) => fn());
  };
  return {
    fly,
    stop,
    release: () => {
      state.down = false;
      run(pressWaits);
    },
    settle: () => run(stillWaits),
    stillWaiting: () => stillWaits.size,
    pressWaiting: () => pressWaits.size,
  };
}

describe('[EXR-C03] flyWhenSettled', () => {
  it('flies once the globe is still when no pointer is down', () => {
    const w = setup({ down: false });
    expect(w.fly).not.toHaveBeenCalled();
    w.settle();
    expect(w.fly).toHaveBeenCalledTimes(1);
  });

  it('waits for the release, then the stillness, and flies once', () => {
    const w = setup({ down: true });
    w.release();
    expect(w.fly).not.toHaveBeenCalled();
    w.settle();
    expect(w.fly).toHaveBeenCalledTimes(1);
  });

  it('a press made during the globe wait makes it wait again, and the moveend under it does not fly', () => {
    const state = { down: false };
    const w = setup(state);
    state.down = true;
    w.settle();
    expect(w.fly).not.toHaveBeenCalled();
    expect(w.pressWaiting()).toBe(1);
    w.release();
    expect(w.stillWaiting()).toBe(1);
    w.settle();
    expect(w.fly).toHaveBeenCalledTimes(1);
  });

  it('keeps waiting through several presses and flies once', () => {
    const state = { down: false };
    const w = setup(state);
    for (let i = 0; i < 3; i++) {
      state.down = true;
      w.settle();
      w.release();
    }
    expect(w.fly).not.toHaveBeenCalled();
    w.settle();
    expect(w.fly).toHaveBeenCalledTimes(1);
  });

  it('cancelling stops the press wait', () => {
    const w = setup({ down: true });
    w.stop();
    w.release();
    w.settle();
    expect(w.fly).not.toHaveBeenCalled();
  });

  it('cancelling stops the globe wait', () => {
    const w = setup({ down: false });
    w.stop();
    w.settle();
    expect(w.fly).not.toHaveBeenCalled();
  });

  it('cancelling during a re-wait stops it', () => {
    const state = { down: false };
    const w = setup(state);
    state.down = true;
    w.settle();
    w.stop();
    w.release();
    w.settle();
    expect(w.fly).not.toHaveBeenCalled();
  });
});
