import { useCallback, useEffect, useRef } from 'react';

/**
 * Tracks the pointers down on `target`. `afterPress(fn)` runs `fn` now if none is down, else once
 * the last one is released or cancelled, and returns a function that cancels it; `pressed()` says
 * whether one is down now; `stop` stops listening and drops what still waits.
 */
export function createAfterPress(target: EventTarget) {
  const down = new Set<number>();
  const waiting = new Set<() => void>();
  const press = (event: Event) => down.add((event as PointerEvent).pointerId);
  const release = (event: Event) => {
    down.delete((event as PointerEvent).pointerId);
    if (down.size > 0) return;
    const run = [...waiting];
    waiting.clear();
    run.forEach((fn) => fn());
  };
  // Capturing, so a handler that stops the event still counts the press.
  target.addEventListener('pointerdown', press, true);
  target.addEventListener('pointerup', release, true);
  target.addEventListener('pointercancel', release, true);
  return {
    pressed: () => down.size > 0,
    afterPress(fn: () => void) {
      if (down.size === 0) {
        fn();
        return () => {};
      }
      waiting.add(fn);
      return () => waiting.delete(fn);
    },
    stop() {
      target.removeEventListener('pointerdown', press, true);
      target.removeEventListener('pointerup', release, true);
      target.removeEventListener('pointercancel', release, true);
      waiting.clear();
    },
  };
}

/**
 * `afterPress(fn)` runs `fn` now if no pointer is down, else once the last one is released or
 * cancelled; it returns a function that cancels it (`createAfterPress`); `pressed()` says whether a
 * pointer is down now. A camera flight started under a press is cut short by MapLibre while the
 * press lasts, and a hold's answer comes while the learner still presses, so the reveal's flight
 * waits for the release, and for the globe to stand still (`flyWhenSettled`, EXR-C03).
 */
export function useAfterPress() {
  const tracker = useRef<ReturnType<typeof createAfterPress> | null>(null);
  useEffect(() => {
    const own = createAfterPress(window);
    tracker.current = own;
    return () => {
      own.stop();
      tracker.current = null;
    };
  }, []);
  const afterPress = useCallback((fn: () => void) => {
    if (tracker.current) return tracker.current.afterPress(fn);
    fn();
    return () => {};
  }, []);
  const pressed = useCallback(() => tracker.current?.pressed() ?? false, []);
  return { afterPress, pressed };
}
