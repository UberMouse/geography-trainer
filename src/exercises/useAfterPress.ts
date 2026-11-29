import { useCallback, useEffect, useRef } from 'react';

/**
 * `afterPress(fn)` runs `fn` now if no pointer is down, else once the last one is released or
 * cancelled; it returns a function that cancels it. A camera flight started under a press is cut
 * short by MapLibre while the press lasts, and a hold's answer comes while the learner still
 * presses, so the reveal's flight waits for the release.
 */
export function useAfterPress() {
  const down = useRef(new Set<number>());
  const waiting = useRef(new Set<() => void>());

  useEffect(() => {
    const press = (event: PointerEvent) => down.current.add(event.pointerId);
    const release = (event: PointerEvent) => {
      down.current.delete(event.pointerId);
      if (down.current.size > 0) return;
      const run = [...waiting.current];
      waiting.current.clear();
      run.forEach((fn) => fn());
    };
    // Capturing, so a handler that stops the event still counts the press.
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
  }, []);

  return useCallback((fn: () => void) => {
    if (down.current.size === 0) {
      fn();
      return () => {};
    }
    waiting.current.add(fn);
    return () => waiting.current.delete(fn);
  }, []);
}
