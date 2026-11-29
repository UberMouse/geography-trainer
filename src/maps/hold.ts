// The press-and-hold gesture as a small state machine (GLB-C20): which events cancel a hold, and
// when it fires. It knows nothing of the map or the DOM; `Globe.tsx` feeds it pointer events.
import type { LngLat } from './geo';

export interface HoldDeps {
  /** How long the press must be kept, in ms. */
  ms: number;
  /** How far, in client CSS px, the pointer may move from the press before the hold is off. */
  slop: number;
  /** Run `fn` after `ms`; the returned function cancels it. */
  schedule(fn: () => void, ms: number): () => void;
  /** The ring's centre in client px while a hold is live, null once it is not. */
  ring(centre: { x: number; y: number } | null): void;
  /** The hold is complete: the point held. */
  fire(at: LngLat): void;
}

export interface Hold {
  /** Start a hold for `pointerId`'s press at client (x, y), holding `at`. Replaces a live one. */
  start(pointerId: number, x: number, y: number, at: LngLat): void;
  /** The pointer moved: a move past the slop from the press cancels. */
  move(pointerId: number, x: number, y: number): void;
  /** A pointer went down: any other than the held one cancels. */
  down(pointerId: number): void;
  /** The pointer was released or cancelled: the held one cancels. */
  up(pointerId: number): void;
  /** Cancel a live hold, whatever the reason. */
  cancel(): void;
}

export function createHold(deps: HoldDeps): Hold {
  let live: { pointerId: number; x: number; y: number; stop: () => void } | null = null;

  const cancel = () => {
    if (!live) return;
    live.stop();
    live = null;
    deps.ring(null);
  };

  return {
    start(pointerId, x, y, at) {
      cancel();
      const stop = deps.schedule(() => {
        live = null;
        deps.ring(null);
        deps.fire(at);
      }, deps.ms);
      live = { pointerId, x, y, stop };
      deps.ring({ x, y });
    },
    move(pointerId, x, y) {
      if (live && live.pointerId === pointerId && Math.hypot(x - live.x, y - live.y) > deps.slop) {
        cancel();
      }
    },
    down(pointerId) {
      if (live && live.pointerId !== pointerId) cancel();
    },
    up(pointerId) {
      if (live && live.pointerId === pointerId) cancel();
    },
    cancel,
  };
}
